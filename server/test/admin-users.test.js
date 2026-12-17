import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import request from 'supertest'
import { signAuthToken } from '../src/security/jwt.js'
import { startIsolatedDatabase } from '../test-support/database.js'

let fixture, app, student, technician, admin
async function createUser(email, role, options = {}) {
  return fixture.User.create({ name: options.name || `${role} Directory User`, email, role, passwordHash: 'private-test-password-hash', ...options })
}
async function authFor(user) {
  return `labfix_auth=${await signAuthToken(user._id)}`
}
function getUsers(path, cookie) {
  const req = request(app).get(`/api/v1/admin/users${path}`)
  return cookie ? req.set('Cookie', cookie) : req
}

before(async () => {
  fixture = await startIsolatedDatabase()
  app = fixture.app
  student = await createUser('directory-student@example.test', 'student')
  technician = await createUser('directory-technician@example.test', 'technician')
  admin = await createUser('directory-admin@example.test', 'admin')
})
after(async () => fixture?.stop())

test('admin user directory requires an active administrator session', async () => {
  assert.equal((await getUsers('')).status, 401)
  assert.equal((await getUsers('', 'labfix_auth=invalid')).status, 401)
  assert.equal((await getUsers('', await authFor(student))).status, 403)
  assert.equal((await getUsers('', await authFor(technician))).status, 403)
  assert.equal((await getUsers('', await authFor(admin))).status, 200)
  const inactive = await createUser('directory-inactive-admin@example.test', 'admin', { isActive: false })
  assert.equal((await getUsers('', await authFor(inactive))).status, 401)
  const deleted = await createUser('directory-deleted-admin@example.test', 'admin')
  const deletedCookie = await authFor(deleted)
  await fixture.User.deleteOne({ _id: deleted._id })
  assert.equal((await getUsers('', deletedCookie)).status, 401)
})

test('user directory returns only safe fields for all three roles', async () => {
  const response = await getUsers('', await authFor(admin))
  assert.equal(response.status, 200)
  const results = response.body.users
  assert.ok(results.some((user) => user.id === String(student._id) && user.role === 'student'))
  assert.ok(results.some((user) => user.id === String(technician._id) && user.role === 'technician'))
  assert.ok(results.some((user) => user.id === String(admin._id) && user.role === 'admin'))
  for (const user of results) {
    assert.deepEqual(Object.keys(user).sort(), ['createdAt', 'email', 'id', 'isActive', 'name', 'role'])
    assert.equal(Object.hasOwn(user, 'passwordHash'), false)
    assert.equal(Object.hasOwn(user, 'token'), false)
    assert.equal(Object.hasOwn(user, 'active'), false)
  }
})

test('directory supports role, active-status, name/email search, and pagination filters', async () => {
  const directoryUsers = await Promise.all([
    createUser('directory-search-student@example.test', 'student', { name: 'Needle Account A' }),
    createUser('needle.technician@example.test', 'technician', { name: 'Needle Account B' }),
    createUser('directory-search-admin@example.test', 'admin', { name: 'Needle Account C' }),
    createUser('directory-inactive-current@example.test', 'student', { name: 'Inactive Current', isActive: false }),
    createUser('directory-inactive-legacy@example.test', 'technician', { name: 'Inactive Legacy', active: false }),
  ])
  const auth = await authFor(admin)

  const page1 = await getUsers('?search=needle&page=1&pageSize=2', auth)
  assert.equal(page1.status, 200)
  assert.equal(page1.body.pagination.total, 3)
  assert.equal(page1.body.pagination.pages, 2)
  assert.equal(page1.body.users.length, 2)
  assert.ok(new Date(page1.body.users[0].createdAt) >= new Date(page1.body.users[1].createdAt))
  const page2 = await getUsers('?search=needle&page=2&pageSize=2', auth)
  assert.equal(page2.body.users.length, 1)
  assert.notEqual(page1.body.users[0].id, page2.body.users[0].id)

  const byEmail = await getUsers('?search=needle.technician%40example.test', auth)
  assert.deepEqual(byEmail.body.users.map((user) => user.email), ['needle.technician@example.test'])
  const technicians = await getUsers('?role=technician&search=needle', auth)
  assert.deepEqual(technicians.body.users.map((user) => user.role), ['technician'])
  assert.equal((await getUsers('?role=student', auth)).body.users.every((user) => user.role === 'student'), true)
  assert.equal((await getUsers('?role=admin', auth)).body.users.every((user) => user.role === 'admin'), true)

  const inactive = await getUsers('?status=inactive&search=inactive', auth)
  assert.equal(inactive.body.pagination.total, 3)
  assert.ok(inactive.body.users.every((user) => user.isActive === false))
  assert.ok(inactive.body.users.some((user) => user.email === 'directory-inactive-current@example.test'))
  assert.ok(inactive.body.users.some((user) => user.email === 'directory-inactive-legacy@example.test'))
  const active = await getUsers('?status=active&search=inactive', auth)
  assert.equal(active.body.pagination.total, 0)
  const empty = await getUsers('?search=no-such-user-should-exist', auth)
  assert.deepEqual(empty.body.users, [])
  assert.equal(empty.body.pagination.total, 0)

  for (const query of ['role=owner', 'status=disabled', 'pageSize=51', 'page=0', 'extra=1']) {
    assert.equal((await getUsers(`?${query}`, auth)).status, 400, query)
  }
  const unchanged = await fixture.User.findById(directoryUsers[0]._id).lean()
  assert.equal(unchanged.name, 'Needle Account A')
})

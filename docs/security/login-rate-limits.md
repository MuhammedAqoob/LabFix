# Login rate limits

LabFix applies two independent in-memory protections to login requests:

- A broad limit of 30 submissions per client IP in a 15-minute window. This counts successful, failed, and validation-rejected requests that reach the login route.
- A failed-credential limit of five confirmed failures for a normalized email and client IP in a 15-minute window. Only a completed password check for a missing account or incorrect password increments it. A successful login clears that pair's failures.

The registration limiter remains five requests per client IP per 15 minutes. All counters are local to the backend process; they reset when the process restarts and are not shared across multiple backend instances. No global account lockout is used.

# Identify writing sessions independently from manuscripts

Each writing session has a stable session ID, while manuscript binding is a separate mutable relationship. A manuscript may own multiple sessions, and a session may be rebound to another manuscript or temporarily become lost when its bound path disappears. Keying session data directly by manuscript path would make these requirements unsafe and is therefore rejected.

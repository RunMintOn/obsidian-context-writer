# Allow concurrent requests across writing sessions

The plugin permits at most one in-flight model request per writing session while allowing different sessions to request concurrently. Every request is identified by session ID and its manuscript snapshot rather than by whichever editor or sidebar is active when the response arrives, preventing navigation from causing cross-session responses.

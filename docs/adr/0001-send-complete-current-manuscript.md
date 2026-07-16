# Send the complete current manuscript on every request

The MVP targets short- and medium-form manuscripts. Every model request includes the complete latest manuscript together with the active writing session history, because preserving authoritative current context is more important than optimizing token usage at this stage. Retrieval, chunk selection, summarization, and silent truncation are deliberately excluded; an oversized context must fail visibly rather than omit content without the user’s knowledge.

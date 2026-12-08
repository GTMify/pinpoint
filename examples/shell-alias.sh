# Add to ~/.zshrc or ~/.bashrc, then `source` it.
# Starts Claude Code in the current project with the Pinpoint channel enabled.
alias claude-pinpoint='claude --dangerously-load-development-channels server:pinpoint'

# Optional: a second project on its own port (one channel server per session).
# Put "env": { "PINPOINT_PORT": "4878" } in that project's .mcp.json instead of
# exporting it here, so each project always gets the same port.

# Cheer Crew

Cheer Crew posts a daily congrats message to a Microsoft Teams chat when someone on a team earns a new Salesforce certification or Agentblazer level. Every post is reviewed by a person before it goes out.

**Status: work in progress.** Nothing here is ready to install yet. This README will cover setup, where it runs, its known limits, and what data it sees, once the first version is done.

## Development

Requires Node 20 or later.

```
npm test            # unit tests
npm run test:guard  # checks that no existing test was removed or weakened
```

Changes to existing tests need a person's sign-off: run `npm run test:baseline` in an interactive terminal to review and save them.

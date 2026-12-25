# When there is a key for a model

1. Security writes the real address of the maker into `partners/model-maker.yaml` in `security-guardrails`. It is open to `agent/upkeep` already.
2. In `platform-agents`: the model and its price into `model/models.yaml`, and its name on the card `upkeep/agent.yaml`. That build signs a new image.
3. In `programs/agents.yaml`: that image, `MODEL_ADDRESS` with the address of the maker, the container `stand-in` away, and `open-to-the-maker.yaml` from this folder at the end, with the numbers that the maker publishes for its door.
4. On the machine of the clusters: `agents/up key`, type what the maker wants with each call, such as `x-api-key: ...` and its version, one on each line, and end with Ctrl-D.
5. `./up programs`, then `agents/check`. Every task looks at its walls again before it begins.
6. The agent does its 100 tests, `npm run play -- upkeep` in `platform-agents`. Below 95 it does no real work. The key stops at 2 pounds a task, whatever the agent does.

To take the key back: `agents/up key < /dev/null`, and end it at the maker too.

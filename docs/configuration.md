# Settings

The settings are in the file `.env`, which the first start makes. Change them with the options of `./workbench.sh start`, or in the file
and then run `./workbench.sh start`. Every value is in single quotes.

## Only some of the applications

```bash
./workbench.sh start --apps workflows,audit
```

The names are `workflows`, `cluster`, `quality` and `audit`. The setup makes the connections between those that are there, and the
start page tells which ones are not in the installation. You can add an application later with the same option: the
connections and the parts of the example that need it are made then. The data of an application that you leave out later
stays.

Without the cluster, the workflows use the model directly. Decide about the cluster before you add your own documents to the
workflows: a knowledge collection belongs to the connection that it was made with.

An application that is down does not stop the others. The start page tells about it, and the next start makes the
connections that were left undone.

## The model

| Option | Setting | |
| --- | --- | --- |
| `--model gemma3:4b` | `WB_MODEL` | Any model of the [Ollama library](https://ollama.com/library). It has to fit in the memory |
| | `WB_EMBEDDING_MODEL` | For searching, `embeddinggemma` by default |
| `--ollama http://host.docker.internal:11434` | `WB_OLLAMA_URL` | An Ollama that you already have. The models are not downloaded for you |
| `--mock` | `WB_MODEL_SOURCE=mock` | No real model: trial text |
| | `WB_OLLAMA_MEMORY` | The most memory that Ollama gets, `6g` by default |
| | `WB_LOADED_MODELS` | How many models stay in memory at a time, 1 by default. With 2 the change from searching to writing is faster |

### An Ollama on your own computer

Ollama has no sign-in, so it must not be open to the network. By default it listens only to the computer itself.

- **Docker Desktop** (Windows, macOS): nothing to change. According to the documentation of Docker, `host.docker.internal` leads to
  programs that listen only to the computer itself. We have not tried this.
- **Docker Engine on Linux:** the containers reach the computer at the address of Docker's own bridge. Make Ollama listen to that
  address and no other. `docker network inspect bridge --format '{{(index .IPAM.Config 0).Gateway}}'` tells it, usually `172.17.0.1`.
  When Ollama is a service, run `sudo systemctl edit ollama` and write

  ```ini
  [Unit]
  After=docker.service

  [Service]
  Environment="OLLAMA_HOST=172.17.0.1"
  ```

  and then `sudo systemctl restart ollama`. The command line needs the same address: `OLLAMA_HOST=172.17.0.1 ollama pull gemma3:4b`.
  We have tried this address with a small test server, not with Ollama: containers reached it, and neither the address of the
  computer in the network nor `127.0.0.1` answered. If the computer has a firewall, allow the port 11434 only from `172.16.0.0/12`.

Do not use `OLLAMA_HOST=0.0.0.0`: it opens Ollama to the whole network, unless a firewall closes the port.

The texts and the search of a collection need the same embedding model. After changing it, or after moving from the mock to
a real model, add the documents to the collection again in AI Workflow Toolkit.

A graphics card: put this in `compose.override.yaml`, after installing the
[NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html).

```yaml
services:
  ollama:
    gpus: all
```

## More computers in the cluster

Other computers join with an agent, which connects to this one. Open the port for them in `.env`:

```text
WB_AGENT_BIND='0.0.0.0'
WB_AGENT_NAMES='server.example.com'
```

`WB_AGENT_NAMES` has the names or addresses of this computer that the agents use, with commas. Then run `./workbench.sh start`. The
connection needs a certificate from both sides, and you accept each computer in Distributed AI Framework. Its
[installation guide](https://github.com/JSP-IT/distributed-ai-framework/blob/main/docs/installation.md) tells how to install an agent.
The address of the controller is `server.example.com:8541`. The port is `WB_AGENT_PORT`.

## Other connections

The applications refuse addresses of your own network unless you name them. Add your hosts with commas:

| Setting | |
| --- | --- |
| `WB_WORKFLOWS_HOSTS` | Hosts that the workflows may use, for example your own systems. The host of `--ollama` is allowed without this |
| `WB_QUALITY_HOSTS` | Hosts of the RAG systems that you measure |
| `WB_AUDIT_HOSTS` | Hosts that the audit application may send webhooks to |

## The rest

| Setting | |
| --- | --- |
| `WB_SIGN_IN` | `shared`: one sign-in with Keycloak. `separate`: each application has its own, and Keycloak is not started. Chosen before the first start |
| `WB_TIME_ZONE` | The time zone of the audit application and of the weekly measurement, `Europe/Helsinki` by default |
| `WB_ADMIN_EMAIL`, `WB_ADMIN_PASSWORD` | The sign-in that the workbench uses for making connections. Change it with `./workbench.sh admin-password` ([more](people.md#the-password-of-the-administrator)) |
| `WB_AUTH_MASTER` | `open` opens the pages of the administrator of Keycloak itself on a server. Only for an emergency ([more](people.md#if-nobody-gets-in)) |
| `WB_BIND`, `WB_HTTP_PORT`, `WB_HTTPS_PORT` | With your own domain: the address and the ports of the proxy |

Do not change the other passwords and keys (`WB_…_PASSWORD`, `WB_…_KEY`, `WB_…_SECRET`) after the first start. The databases and the encrypted
credentials belong to them.

## Changing the containers

`compose.override.yaml` is yours, and Git leaves it alone. It can change anything of [compose.yaml](../compose.yaml), for example try your own
build of an application:

```yaml
services:
  workflows:
    image: ai-workflow-toolkit:my-build
```

The files in `proxy/` are part of a version. `./workbench.sh compose ...` runs any command of Docker Compose with the right settings.

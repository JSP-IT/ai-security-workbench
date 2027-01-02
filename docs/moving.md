# Moving to another computer or address

| | What moves | The address |
|---|---|---|
| [With a backup](#with-a-backup) | Everything: the contents, the people, the passwords, the settings | Stays the same |
| [The contents into a new installation](#the-contents-into-a-new-installation) | What the applications have: assessments, workflows, guidelines, measurements, jobs | The one that you chose for the new installation |

Keep the old installation until you have tried the new one, but do not use both. The copies open everything: move them over an encrypted
connection, and delete them when you no longer need them.

## With a backup

1. On the old computer: `./workbench.sh backup` and then `./workbench.sh stop`.
2. Install the same version of this repository on the new computer, and copy the folder of the backup to its `backups`.
3. On the new computer: `./workbench.sh restore backups/2026-12-27-180000`. It also brings `.env`, and gets the models again.
4. Lead the names in your name server to the new computer.

Agents on other computers find the new one by the same name and need nothing.

## The contents into a new installation

Use this when the address changes, or when you have a **copy of the databases and volumes** of a workbench that somebody else ran. The new
installation keeps its own address, passwords and sign-in service. What its applications have is replaced.

You need these files in a folder, here `copy`:

| File | From |
|---|---|
| `workflows.dump`, `cluster.dump`, `audit.dump` | The databases, made with `pg_dump -Fc` |
| `quality.tar`, `audit.tar`, `agent.tar`, `state.tar` | The volumes, with their files at the root of the archive |
| `keys` | The four lines `WB_WORKFLOWS_KEY`, `WB_CLUSTER_KEY`, `WB_QUALITY_KEY` and `WB_AUDIT_KEY` of the old `.env` |

**The keys belong to the data.** Without them the evidence files of Security Audit Toolkit and the saved credentials do not open, and Distributed AI
Framework does not start.

From an old workbench that still runs, you get the files like this:

```bash
umask 077; mkdir copy
for name in workflows cluster audit; do
  ./workbench.sh compose exec -T db pg_dump -U postgres -Fc "$name" > "copy/$name.dump"
done
./workbench.sh stop
for name in quality audit agent state; do
  docker run --rm -v "ai-security-workbench_$name:/data:ro" alpine:3 tar -C /data -cf - . > "copy/$name.tar"
done
grep -E '^WB_(WORKFLOWS|CLUSTER|QUALITY|AUDIT)_KEY=' .env > copy/keys
```

Then on the new computer:

1. Install the same version or a newer one as in [Installation](installation.md#on-a-server-with-your-own-domain), with `--no-example`.
   Give the **same name of the organisation**, the same language, and as `--admin-email` the address of somebody who was an administrator in the
   old workbench. Use the same way to sign in, shared or separate.
2. Copy the folder `copy` beside `workbench.sh`, and bring the contents:

   ```bash
   ./workbench.sh stop
   while IFS= read -r line; do
     sed -i "/^${line%%=*}=/d" .env && printf '%s\n' "$line" >> .env
   done < copy/keys
   ./workbench.sh compose up -d --wait db
   for name in workflows cluster audit; do
     ./workbench.sh compose exec -T db dropdb -U postgres --force "$name"
     ./workbench.sh compose exec -T db createdb -U postgres -O "$name" "$name"
     ./workbench.sh compose exec -T db psql -q -U postgres -c "REVOKE CONNECT ON DATABASE $name FROM PUBLIC"
     ./workbench.sh compose exec -T db pg_restore -U postgres -d "$name" --no-owner --no-privileges --role="$name" --exit-on-error < "copy/$name.dump"
   done
   for name in quality audit agent state; do
     docker run --rm -i -v "ai-security-workbench_$name:/data" alpine:3 \
       sh -c 'find /data -mindepth 1 -delete; tar -C /data -xpf -' < "copy/$name.tar"
   done
   ./workbench.sh start
   ```

   `start` brings the databases to the new version and repairs the connections that have an address in them.
3. With the shared sign-in, [add the people](people.md) with **the same email addresses** as before and choose their groups. Each of them
   finds their own earlier work. With separate sign-ins the people and their passwords came with the databases: tell the workbench the
   password of the administrator with `./workbench.sh admin-password`, and run `./workbench.sh start` again.
4. Look at the start page, open an assessment with an evidence file, and run a workflow.
5. Agents on other computers must be told the new address, in `controller` of their `agent.yaml`.

Links in old results and reports still have the old address.

# People and levels

## One sign-in

Keycloak has the people of the workbench. You sign in once, and every application opens. Signing out of one signs you out of
all of them. The sign-in page follows the language that you have chosen.

Four groups give the level in every application:

| Group | May | In AI Workflow Toolkit, Distributed AI Framework and RAG Quality Studio | In Security Audit Toolkit |
| --- | --- | --- | --- |
| Readers | Read everything, change nothing | viewer | viewer |
| Auditors | Also read the logs, the people and the settings | auditor | auditor: makes assessments |
| Users | Do the daily work: decide on proposals, run measurements, answer assessments | operator | contributor |
| Administrators | Also keep the people, the connections and the settings | admin | administrator of the organisation and of the installation |

When the workbench is started in Finnish, the groups are *Lukijat*, *Auditoijat*, *Käyttäjät* and *Ylläpitäjät*.

AI Workflow Toolkit has one more level, editor, for people who build workflows. Give it to a person in Keycloak: the role `editor` of
the client `ai-workflow-toolkit`.

## Adding people

1. Sign in as the administrator at `http://auth.workbench.localhost:8540/admin/workbench/console/`, or with your own domain
   `https://auth.<your domain>/admin/workbench/console/`.
2. *Users*, *Add user*: the email address and the name. Choose the group.
3. *Credentials*, *Set password*: a temporary password, which the person changes at the first sign-in.

A person gets an account in an application at the first sign-in there. When somebody leaves, turn the account off in Keycloak
and use *Sign out* under *Sessions*. API keys that the person has made are separate: remove them in the application.

## The first sign-ins

`./workbench.sh sign-in` shows the sign-in of the administrator, which was generated at the first start. In the example it also shows one
invented person for each of the other groups, with a generated password that is different in every installation.

## The password of the administrator

Change the generated password: with one sign-in in Keycloak at `http://auth.workbench.localhost:8540/realms/workbench/account/`, or with
separate sign-ins in every application, to the same new one. Then tell it to the workbench:

```bash
./workbench.sh admin-password
```

The command asks for the password and saves it in `.env`. The workbench signs in with it only when there is something to do, for
example after the first start, when you add an application, and twice a year when it
[renews the keys](how-it-works.md#the-keys-last-for-a-year). A start that has nothing to do does not need it. If the password is not
right, the start tells it, tries it once and not in the other applications, and leaves the rest as it was.

**A second step in the sign-in**, such as a code from a phone, cannot be given by the workbench. Make another person for it in the
group Administrators, or with separate sign-ins an administrator in every application, with a long password and without the
second step. Give that address and password with the same command. In Security Audit Toolkit it also has to be an administrator of the
installation.

## If nobody gets in

`.env` has the password of `keycloak-admin`, the administrator of Keycloak itself (`WB_AUTH_ADMIN_PASSWORD`). On your own computer
its pages are at `http://auth.workbench.localhost:8540/admin/`. On a server they are closed to the network. To use them, add
`WB_AUTH_MASTER='open'` to `.env`, run `./workbench.sh start`, and take the line away and start again as soon as you are ready.

## Without the shared sign-in

`./workbench.sh start --sign-in separate`, before the first start, leaves Keycloak out and saves about 500 MB of memory. Each application then
has its own people and passwords. The administrator and the example people are made in all of them with the same sign-in, but
you sign in to each, and later changes are made in each.

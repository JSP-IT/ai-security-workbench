// The realm that Keycloak takes in when it starts for the first time: the four applications, the four groups and the first
// people. Later changes are made in Keycloak's own pages.
import { ADMIN_NAME, APPS, CLIENT_IDS, EXAMPLE_PEOPLE, GROUPS, LEVELS } from './names.mjs';

const INTERNAL = { workflows: 'http://workflows:8530', cluster: 'http://cluster:8520', quality: 'http://quality:8080', audit: 'http://audit:8080' };
const NAMES = {
  workflows: { en: 'AI Workflow Toolkit', fi: 'Tekoälytyönkulut' },
  cluster: { en: 'Distributed AI Framework', fi: 'Hajautettu tekoäly' },
  quality: { en: 'RAG Quality Studio', fi: 'RAG-laadunvarmistus' },
  audit: { en: 'Security Audit Toolkit', fi: 'Tietoturvakatselmus' },
};
const TITLE = { en: 'AI Security Workbench', fi: 'Tekoäly- ja tietoturvatyöpöytä' };
/** In Keycloak an administrator also keeps the people and their groups. */
const PEOPLE_RIGHTS = ['manage-users', 'view-users', 'query-users', 'query-groups', 'view-realm', 'view-clients'];

/** @param secrets the client secret of each application */
export function realm(s, secrets) {
  const l = s.language;
  const group = (level) => ({
    name: GROUPS[l][level],
    path: `/${GROUPS[l][level]}`,
    clientRoles: {
      ...Object.fromEntries(APPS.map((a) => [CLIENT_IDS[a], a === 'audit' && level === 'admin' ? ['admin', 'platform-admin'] : [LEVELS[level][a]]])),
      ...(level === 'admin' ? { 'realm-management': PEOPLE_RIGHTS } : {}),
    },
    subGroups: [],
  });
  const person = (level, { email, first, last, password }) => ({
    username: email, email, emailVerified: true, enabled: true, firstName: first, lastName: last,
    attributes: { locale: [l] },
    credentials: [{ type: 'password', value: password, temporary: false }],
    realmRoles: ['default-roles-workbench'],
    groups: [`/${GROUPS[l][level]}`],
  });
  const roles = (app) => [...new Set([...Object.values(LEVELS).map((r) => r[app]), ...(app === 'workflows' ? ['editor'] : []), ...(app === 'audit' ? ['platform-admin'] : [])])];
  const client = (app) => {
    const id = CLIENT_IDS[app];
    const url = s.url(app);
    return {
      clientId: id,
      name: NAMES[app][l],
      enabled: true,
      protocol: 'openid-connect',
      publicClient: false,
      clientAuthenticatorType: 'client-secret',
      secret: secrets[app],
      rootUrl: url,
      baseUrl: '/',
      redirectUris: [`${url}/auth/oidc/callback`],
      webOrigins: [],
      standardFlowEnabled: true,
      implicitFlowEnabled: false,
      directAccessGrantsEnabled: false,
      serviceAccountsEnabled: false,
      frontchannelLogout: false,
      // The tokens for an application carry only its own roles, and no rights in Keycloak.
      fullScopeAllowed: false,
      attributes: {
        'pkce.code.challenge.method': 'S256',
        'backchannel.logout.url': `${INTERNAL[app]}/auth/oidc/backchannel-logout`,
        'backchannel.logout.session.required': 'true',
        'backchannel.logout.revoke.offline.tokens': 'false',
        'post.logout.redirect.uris': `${url}/`,
      },
      protocolMappers: [
        {
          name: 'client roles in tokens',
          protocol: 'openid-connect',
          protocolMapper: 'oidc-usermodel-client-role-mapper',
          consentRequired: false,
          config: {
            'usermodel.clientRoleMapping.clientId': id,
            'claim.name': `resource_access.${id}.roles`,
            multivalued: 'true',
            'jsonType.label': 'String',
            'id.token.claim': 'true',
            'access.token.claim': 'true',
            'userinfo.token.claim': 'true',
          },
        },
      ],
      defaultClientScopes: ['web-origins', 'acr', 'basic', 'profile', 'roles', 'email'],
      optionalClientScopes: [],
    };
  };
  return {
    realm: 'workbench',
    enabled: true,
    displayName: TITLE[l],
    sslRequired: 'external',
    registrationAllowed: false,
    loginWithEmailAllowed: true,
    duplicateEmailsAllowed: false,
    registrationEmailAsUsername: true,
    resetPasswordAllowed: false,
    rememberMe: false,
    verifyEmail: false,
    editUsernameAllowed: false,
    bruteForceProtected: true,
    permanentLockout: false,
    failureFactor: 10,
    waitIncrementSeconds: 60,
    maxFailureWaitSeconds: 900,
    passwordPolicy: 'length(12) and notUsername and notEmail and maxLength(128)',
    internationalizationEnabled: true,
    supportedLocales: ['fi', 'en'],
    defaultLocale: l,
    // Texts that Keycloak does not have in Finnish.
    localizationTexts: { fi: { showPassword: 'Näytä salasana', hidePassword: 'Piilota salasana' } },
    accessTokenLifespan: 300,
    ssoSessionIdleTimeout: 28800,
    ssoSessionMaxLifespan: 43200,
    revokeRefreshToken: true,
    refreshTokenMaxReuse: 0,
    browserSecurityHeaders: {
      contentSecurityPolicy: "frame-src 'self'; frame-ancestors 'self'; object-src 'none';",
      xContentTypeOptions: 'nosniff',
      referrerPolicy: 'no-referrer',
      strictTransportSecurity: s.local ? '' : 'max-age=31536000',
      xFrameOptions: 'SAMEORIGIN',
      xRobotsTag: 'none',
    },
    roles: { client: Object.fromEntries(APPS.map((a) => [CLIENT_IDS[a], roles(a).map((name) => ({ name }))])) },
    groups: Object.keys(LEVELS).map(group),
    clients: APPS.map(client),
    users: [
      person('admin', { email: s.admin.email, first: ADMIN_NAME.first, last: ADMIN_NAME.last[l], password: s.admin.password }),
      ...(s.example ? Object.entries(EXAMPLE_PEOPLE).map(([level, p]) => person(level, { ...p, last: p.last[l], password: s.examplePassword })) : []),
    ],
  };
}

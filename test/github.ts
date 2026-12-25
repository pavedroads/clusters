// GitHub as the last check sees it, played: a signer with fresh keys, a certificate for one run, a line in a public log, and the build record in the form that GitHub writes.
// Nothing here is weaker than the real thing: the program of the clusters looks at every signature, only that it trusts our keys instead of Sigstore's.
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { MANIFEST, EMPTY, BUNDLE, asDocument, type Registry } from '../stores/filler/registry.ts'
import { buildHome } from '../words.js'

/** What GitHub knows about one run. Whatever is left out is as in a build of `main` by our shared build. */
export type Run = { repository: string, number?: string, ref?: string, trigger?: string, owner?: string, signer?: string, runner?: string, says?: { repository?: string, ref?: string } }

const BUILD_RECORD = 'https://slsa.dev/provenance/v1'
export type Said = { type: string, predicate: object }
const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest()
const base64 = (data: Buffer | string) => Buffer.from(data).toString('base64')
const spki = (key: KeyObject): Buffer => key.export({ type: 'spki', format: 'der' })
const keys = (namedCurve: 'P-256' | 'P-384') => generateKeyPairSync('ec', { namedCurve })

// ---------------------------------------------------------------- the few pieces of a certificate
const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts), n = body.length
  return Buffer.concat([Buffer.from([tag, ...n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]]), body])
}
const list = (...parts: Buffer[]) => der(0x30, ...parts), octets = (data: Buffer) => der(0x04, data), utf8 = (text: string) => der(0x0c, Buffer.from(text)), bits = (data: Buffer) => der(0x03, Buffer.from([0]), data)
const oid = (dotted: string): Buffer => {
  const [first = 0, second = 0, ...rest] = dotted.split('.').map(Number)
  return der(0x06, Buffer.from([first * 40 + second, ...rest.flatMap(n => { const out = [n & 127]; for (let left = n >> 7; left; left >>= 7) out.unshift(left & 127 | 128); return out })]))
}
const time = (at: number) => der(0x17, Buffer.from(new Date(at * 1000).toISOString().replace(/^..|[-:T]|\.\d+/g, '')))
const name = (common?: string) => list(...common ? [der(0x31, list(oid('2.5.4.3'), utf8(common)))] : [])
const extension = (id: string, value: Buffer, critical = false) => list(oid(id), ...critical ? [der(0x01, Buffer.from([0xff]))] : [], octets(value))
const WITH_SHA384 = list(oid('1.2.840.10045.4.3.3'))

type Wants = { by: { name: string, key: KeyObject }, to?: string, key: KeyObject, from: number, until: number, extensions: Buffer[] }
const body = ({ by, to, key, from, until, extensions }: Wants) => list(der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, Buffer.from([1, ...sha256(spki(key)).subarray(0, 15)])), WITH_SHA384, name(by.name), list(time(from), time(until)), name(to), spki(key), der(0xa3, list(...extensions)))
const certificate = (wants: Wants) => { const inner = body(wants); return list(inner, WITH_SHA384, bits(sign('sha384', inner, wants.by.key))) }

const ISSUER = 'https://token.actions.githubusercontent.com', GITHUB = 'https://github.com/'
export const OWNER = '372887418', NUMBER = '1106600017'
/** How a version of our shared build signs: with the name that its repository had then. */
export const sharedBuild = (version: string, home = buildHome(version), file = 'app.yml') => `${GITHUB}pavedroads/${home}/.github/workflows/${file}@refs/tags/${version}`

/** A signer with fresh keys. `root` is what the last check has to trust, in the form of rules/trust/trusted_root.json. */
export function github(version: string) {
  const root = keys('P-384'), middle = keys('P-384'), log = keys('P-256'), times = keys('P-256'), now = Math.floor(Date.now() / 1000), year = 365 * 86_400, CA = 'played-sigstore', MIDDLE = 'played-sigstore-intermediate'
  const isCa = extension('2.5.29.19', list(der(0x01, Buffer.from([0xff]))), true), mayIssue = extension('2.5.29.15', der(0x03, Buffer.from([1, 6])), true), signsCode = extension('2.5.29.37', list(oid('1.3.6.1.5.5.7.3.3')))
  const top = certificate({ by: { name: CA, key: root.privateKey }, to: CA, key: root.publicKey, from: now - year, until: now + year, extensions: [mayIssue, isCa] })
  const between = certificate({ by: { name: CA, key: root.privateKey }, to: MIDDLE, key: middle.publicKey, from: now - year, until: now + year, extensions: [mayIssue, signsCode, isCa] })
  const known = (key: KeyObject) => ({ hashAlgorithm: 'SHA2_256', publicKey: { rawBytes: base64(spki(key)), keyDetails: 'PKIX_ECDSA_P256_SHA_256', validFor: { start: new Date((now - year) * 1000).toISOString() } }, logId: { keyId: base64(sha256(spki(key))) } })
  let line = 1000

  /** The certificate of one run: ten minutes long, with everything GitHub says about the run, and the mark of the log of certificates. */
  const forRun = ({ repository, number = NUMBER, ref = 'refs/heads/main', trigger = 'push', owner = OWNER, signer = sharedBuild(version), runner = 'github-hosted' }: Run, key: KeyObject): Buffer => {
    const home = `${GITHUB}${repository}`, ci = `${home}/.github/workflows/ci.yml@${ref}`, commit = sha256(repository).toString('hex').slice(0, 40), organisation = repository.split('/')[0]!
    const old: [number, string][] = [[1, ISSUER], [2, trigger], [3, commit], [4, 'ci'], [5, repository], [6, ref]]
    const fields: [number, string][] = [[8, ISSUER], [9, signer], [10, commit], [11, runner], [12, home], [13, commit], [14, ref], [15, number], [16, GITHUB + organisation], [17, owner], [18, ci], [19, commit], [20, trigger], [21, `${home}/actions/runs/1/attempts/1`], [22, 'public']]
    const extensions = [extension('2.5.29.15', der(0x03, Buffer.from([7, 0x80])), true), signsCode, extension('2.5.29.17', list(der(0x86, Buffer.from(signer))), true),
      ...old.map(([n, text]) => extension(`1.3.6.1.4.1.57264.1.${n}`, Buffer.from(text))), ...fields.map(([n, text]) => extension(`1.3.6.1.4.1.57264.1.${n}`, utf8(text)))]
    const wants = { by: { name: MIDDLE, key: middle.privateKey }, key, from: now - 60, until: now + 540, extensions }, inner = body(wants)
    const at = Buffer.alloc(8), size = Buffer.alloc(3), short = (n: number) => Buffer.from([n >> 8, n & 255])
    at.writeBigUInt64BE(BigInt(now) * 1000n); size.writeUIntBE(inner.length, 0, 3)
    const mark = sign('sha256', Buffer.concat([Buffer.from([0, 0]), at, Buffer.from([0, 1]), sha256(spki(middle.publicKey)), size, inner, Buffer.from([0, 0])]), times.privateKey)
    const stamp = Buffer.concat([Buffer.from([0]), sha256(spki(times.publicKey)), at, Buffer.from([0, 0, 4, 3]), short(mark.length), mark])
    return certificate({ ...wants, extensions: [...extensions, extension('1.3.6.1.4.1.11129.2.4.2', octets(Buffer.concat([short(stamp.length + 2), short(stamp.length), stamp])))] })
  }

  /** The build record of an image, signed and written into the log, as one file. `says` is for a record whose text says something else than its certificate. `other` is another statement in its place. */
  const record = (digest: string, run: Run, other?: Said): string => {
    const own = keys('P-256'), leaf = forRun(run, own.publicKey), { repository, number = NUMBER, ref = 'refs/heads/main', trigger = 'push', owner = OWNER, says = {} } = run
    const statement = JSON.stringify({
      _type: 'https://in-toto.io/Statement/v1', subject: [{ name: `ghcr.io/${repository}`, digest: { sha256: digest.slice(7) } }], predicateType: other?.type ?? BUILD_RECORD,
      predicate: other?.predicate ?? {
        buildDefinition: {
          buildType: 'https://actions.github.io/buildtypes/workflow/v1', externalParameters: { workflow: { ref: says.ref ?? ref, repository: GITHUB + (says.repository ?? repository), path: '.github/workflows/ci.yml' } },
          internalParameters: { github: { event_name: trigger, repository_id: number, repository_owner_id: owner, runner_environment: 'github-hosted' } }
        },
        runDetails: { builder: { id: sharedBuild(version) }, metadata: { invocationId: `${GITHUB}${repository}/actions/runs/1/attempts/1` } }
      }
    })
    const type = 'application/vnd.in-toto+json', sig = base64(sign('sha256', Buffer.from(`DSSEv1 ${type.length} ${type} ${Buffer.byteLength(statement)} ${statement}`), own.privateKey)), envelope = { payload: base64(statement), payloadType: type, signatures: [{ sig }] }
    const pem = `-----BEGIN CERTIFICATE-----\n${base64(leaf).replace(/.{64}(?=.)/g, '$&\n')}\n-----END CERTIFICATE-----\n`, hash = (text: string) => ({ algorithm: 'sha256', value: sha256(text).toString('hex') })
    const entry = JSON.stringify({ apiVersion: '0.0.1', kind: 'dsse', spec: { envelopeHash: hash(JSON.stringify(envelope)), payloadHash: hash(statement), signatures: [{ signature: sig, verifier: base64(pem) }] } })
    const logId = sha256(spki(log.publicKey)), logIndex = line++, tree = base64(sha256(Buffer.concat([Buffer.from([0]), Buffer.from(entry)]))), head = `rekor.sigstore.dev - 1\n1\n${tree}\n`
    const promise = sign('sha256', Buffer.from(JSON.stringify({ body: base64(entry), integratedTime: now, logID: logId.toString('hex'), logIndex })), log.privateKey)
    return JSON.stringify({
      mediaType: BUNDLE, dsseEnvelope: envelope, verificationMaterial: { certificate: { rawBytes: base64(leaf) }, tlogEntries: [{
        logIndex: String(logIndex), logId: { keyId: base64(logId) }, kindVersion: { kind: 'dsse', version: '0.0.1' }, integratedTime: String(now), inclusionPromise: { signedEntryTimestamp: base64(promise) }, canonicalizedBody: base64(entry),
        inclusionProof: { logIndex: '0', rootHash: tree, treeSize: '1', hashes: [], checkpoint: { envelope: `${head}\n— rekor.sigstore.dev ${base64(Buffer.concat([logId.subarray(0, 4), sign('sha256', Buffer.from(head), log.privateKey)]))}\n` } }
      }] }
    })
  }

  return {
    record,
    root: JSON.stringify({
      mediaType: 'application/vnd.dev.sigstore.trustedroot+json;version=0.1', tlogs: [{ baseUrl: 'https://rekor.sigstore.dev', ...known(log.publicKey) }], ctlogs: [{ baseUrl: 'https://ctfe.sigstore.dev/2022', ...known(times.publicKey) }], timestampAuthorities: [],
      certificateAuthorities: [{ subject: { organization: 'sigstore.dev', commonName: 'sigstore' }, uri: 'https://fulcio.sigstore.dev', certChain: { certificates: [between, top].map(one => ({ rawBytes: base64(one) })) }, validFor: { start: new Date((now - year) * 1000).toISOString() } }]
    })
  }
}

/** Puts a record beside an image, the way GitHub does. */
export async function attach(registry: Registry, repo: string, image: { digest: string, size: number }, bundle: string, type = BUILD_RECORD): Promise<string> {
  const put = async (data: string) => { const bytes = Buffer.from(data), digest = `sha256:${sha256(bytes).toString('hex')}`; await registry.putBlob(repo, digest, bytes.length, async () => bytes); return { digest, size: bytes.length } }
  const it = asDocument({
    schemaVersion: 2, mediaType: MANIFEST, artifactType: BUNDLE, config: { mediaType: EMPTY, ...await put('{}') }, layers: [{ mediaType: BUNDLE, ...await put(bundle) }], subject: { mediaType: MANIFEST, ...image },
    annotations: { 'org.opencontainers.image.created': new Date().toISOString(), 'dev.sigstore.bundle.content': 'dsse-envelope', 'dev.sigstore.bundle.predicateType': type }
  } as { mediaType: string })
  await registry.putDocument(repo, it)
  return it.digest
}

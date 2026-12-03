// Default fixtures model released staging, not an unmerged core PR.
export const tagHostMode = process.env.STUDIO_TAG_HOST_MODE || 'base'
const profiles = {
  base: { 'chat-metadata-patch-v1': 1 },
  legacy: {},
  pr: { 'chat-metadata-patch-v1': 1, 'chat-conditional-message-v1': 1 },
}
if (!Object.hasOwn(profiles, tagHostMode)) throw Error(`Unknown STUDIO_TAG_HOST_MODE: ${tagHostMode}`)
export const tagHostCapabilities = profiles[tagHostMode]
export function assertTagPatchSupported(host, patch) {
  if (patch.expectedSource && !(host?.capabilities?.['chat-conditional-message-v1'] >= 1)) throw Error('Fixture received unsupported expectedSource')
  if (patch.metadata_patch && !(host?.capabilities?.['chat-metadata-patch-v1'] >= 1)) throw Error('Fixture received unsupported metadata_patch')
}

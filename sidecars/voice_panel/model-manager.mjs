import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

export async function loadModelManager(project) {
  const { createModelManager } = await import(pathToFileURL(join(project, 'scripts/model-manager-client.mjs')).href);
  return createModelManager(project, 'Antigravity');
}

export async function loadPortraitLibrary(project) {
  const { createPortraitLibrary } = await import(pathToFileURL(join(project, 'scripts/character-portraits.mjs')).href);
  return createPortraitLibrary(project);
}

export async function loadVoiceClones(project, manager, options) {
  const { createVoiceClones } = await import(pathToFileURL(join(project, 'scripts/voice-clones.mjs')).href);
  return createVoiceClones(project, manager, options);
}

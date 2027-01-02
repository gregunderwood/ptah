// Every voice the narration can be spoken in, and the choice among them: the one ptah.config names, or under auto a free one this machine can run.

import { chatterboxProvider } from './chatterbox-provider.mjs';
import {
  PROVIDER_OVERRIDE_VARIABLE,
  formatGigabytes,
  formatSeconds,
  readMachine,
} from './machine.mjs';
import { pollyProvider } from './polly-provider.mjs';

export const AUTO_PROVIDER = 'auto';
export const DEFAULT_PROVIDER = pollyProvider.name;
// A new provider is one module and one entry here; nothing that voices or links clips names a provider.
export const VOICE_PROVIDERS = {
  [pollyProvider.name]: pollyProvider,
  [chatterboxProvider.name]: chatterboxProvider,
};
// Past this, voicing on the machine keeps the presenter waiting too long, so auto leaves the narration silent instead.
export const AUTO_COMPUTE_SECONDS_AT_MOST = 20 * 60;

// Each provider's own section under narration, for the config check: Polly's voice, region and engine.
export function listProviderSettingKeys() {
  return Object.fromEntries(
    Object.values(VOICE_PROVIDERS)
      .filter((provider) => provider.settingKeys?.length > 0)
      .map((provider) => [provider.name, provider.settingKeys]),
  );
}

export function listProviderChoices() {
  return [...Object.keys(VOICE_PROVIDERS), AUTO_PROVIDER];
}

export function findVoiceProvider(name) {
  const provider = VOICE_PROVIDERS[name];
  if (!provider) {
    throw new Error(
      `there is no voice provider named ${name}; choose one of ${listProviderChoices().join(', ')}`,
    );
  }
  return provider;
}

export function readProviderChoice(narration, machine) {
  const override = machine.env[PROVIDER_OVERRIDE_VARIABLE];
  if (!override) return { name: narration.provider, source: 'ptah.config' };
  if (!listProviderChoices().includes(override)) {
    throw new Error(
      `${PROVIDER_OVERRIDE_VARIABLE} is ${override}; choose one of ${listProviderChoices().join(', ')}`,
    );
  }
  return { name: override, source: PROVIDER_OVERRIDE_VARIABLE };
}

// The default provider is paid, so a capture speaks only in a voice somebody chose.
export function isVoiceChosen(narration, machine = readMachine()) {
  return (
    Boolean(machine.env[PROVIDER_OVERRIDE_VARIABLE]) ||
    narration.isProviderNamed === true
  );
}

export function buildVoice(providerName, narration, machine) {
  return findVoiceProvider(providerName).buildVoice({
    settings: narration[providerName] ?? {},
    machine,
  });
}

export function listFreeProviders() {
  return Object.values(VOICE_PROVIDERS).filter((provider) => provider.isFree);
}

// The voices whose clips a deck may link: the one named, or under auto every free one, in the order auto tries them.
export function listNarrationVoices(narration, machine = readMachine()) {
  const { name } = readProviderChoice(narration, machine);
  if (name !== AUTO_PROVIDER) return [buildVoice(name, narration, machine)];
  return listFreeProviders().map((provider) =>
    buildVoice(provider.name, narration, machine),
  );
}

// countSecondsToVoice(voice) resolves to the speech still to voice in that voice, leaving out the clips already voiced, here or published.
// serverFailure says why the voice server stopped partway through this run, so the rest is voiced without it.
export async function chooseVoice({
  narration,
  machine = readMachine(),
  countSecondsToVoice,
  serverFailure = null,
}) {
  const { name } = readProviderChoice(narration, machine);
  const choose = name === AUTO_PROVIDER ? chooseFreeVoice : chooseNamedVoice;
  return choose({
    name,
    narration,
    machine,
    countSecondsToVoice,
    serverFailure,
  });
}

async function chooseNamedVoice({
  name,
  narration,
  machine,
  countSecondsToVoice,
  serverFailure,
}) {
  const provider = findVoiceProvider(name);
  const voice = buildVoice(name, narration, machine);
  const server = provider.findServer?.(machine);
  if (!server) return { voice, canVoice: true, reason: null };
  const { judgement, ...place } = choosePlace({
    provider,
    voice,
    server,
    machine,
    secondsToVoice: await countSecondsToVoice(voice),
    serverFailure,
  });
  return {
    ...place,
    canVoice: judgement.canVoice,
    reason: judgement.canVoice
      ? null
      : `${provider.title} cannot run on the voice server or here: ${place.serverRefusal}; ${provider.title} ${judgement.reason}`,
  };
}

async function chooseFreeVoice({
  narration,
  machine,
  countSecondsToVoice,
  serverFailure,
}) {
  const refusals = [];
  for (const provider of listFreeProviders()) {
    const voice = buildVoice(provider.name, narration, machine);
    const { judgement, ...place } = choosePlace({
      provider,
      voice,
      server: provider.findServer?.(machine),
      machine,
      secondsToVoice: await countSecondsToVoice(voice),
      serverFailure,
    });
    if (judgement.canVoice) {
      return {
        ...place,
        canVoice: true,
        isAutomatic: true,
        reason: `${provider.title}, because ${judgement.reason}`,
      };
    }
    const serverReason = place.serverRefusal ? `${place.serverRefusal}; ` : '';
    refusals.push({
      ...place,
      reason: `${serverReason}${provider.title} ${judgement.reason}`,
    });
  }
  return {
    voice: refusals[0].voice,
    serverRefusal: refusals[0].serverRefusal,
    canVoice: false,
    isAutomatic: true,
    reason: `no free voice can run here, and auto never picks a paid one: ${refusals.map((refusal) => refusal.reason).join('; ')}`,
  };
}

// The voice server when there is one that can take the narration, and otherwise this machine, if it can.
function choosePlace({
  provider,
  voice,
  server,
  machine,
  secondsToVoice,
  serverFailure,
}) {
  const judgeHere = () => judgeFreeProvider(provider, machine, secondsToVoice);
  if (!server || secondsToVoice === 0) {
    return { voice, serverRefusal: null, judgement: judgeHere() };
  }
  const serverJudgement = serverFailure
    ? { canVoice: false, reason: serverFailure }
    : provider.judgeServer(server, voice, machine);
  if (serverJudgement.canVoice) {
    return {
      voice: { ...voice, server },
      serverRefusal: null,
      judgement: serverJudgement,
    };
  }
  return {
    voice,
    serverRefusal: serverJudgement.reason,
    judgement: judgeHere(),
  };
}

export function judgeFreeProvider(provider, machine, secondsToVoice) {
  if (secondsToVoice === 0) {
    return { canVoice: true, reason: 'its clips are all voiced already' };
  }
  const readiness = provider.checkReadiness(machine);
  if (!readiness.isReady) {
    return { canVoice: false, reason: `is ${readiness.reason}` };
  }
  if (machine.freeMemoryBytes < provider.memoryNeededBytes) {
    return {
      canVoice: false,
      reason: `needs ${formatGigabytes(provider.memoryNeededBytes)} of free memory and this machine has ${formatGigabytes(machine.freeMemoryBytes)}`,
    };
  }
  const computeSeconds =
    secondsToVoice * provider.computeSecondsPerSpokenSecond;
  const estimate = `${formatSeconds(secondsToVoice)} of speech should take about ${formatSeconds(computeSeconds)} to voice`;
  if (computeSeconds > AUTO_COMPUTE_SECONDS_AT_MOST) {
    return {
      canVoice: false,
      reason: `is too slow for this narration: ${estimate}, over the ${formatSeconds(AUTO_COMPUTE_SECONDS_AT_MOST)} auto allows`,
    };
  }
  return {
    canVoice: true,
    reason: `it is installed, ${formatGigabytes(machine.freeMemoryBytes)} of memory is free of the ${formatGigabytes(provider.memoryNeededBytes)} it needs, and ${estimate}`,
  };
}

// A demo on a real box drives it as it is, so a script's prepare and cleanUp, which set up and clear data, never run there.

export const BOX_ADDRESS_VARIABLE = 'PTAH_BOX_URL';
const DATA_HOOKS = ['prepare', 'cleanUp'];

export function findBoxHookRefusal(script, environment = process.env) {
  const boxAddress = environment[BOX_ADDRESS_VARIABLE];
  if (!boxAddress) return null;
  const hooks = DATA_HOOKS.filter((hook) => script[hook] !== undefined);
  if (hooks.length === 0) return null;
  return `refusing to record ${script.name} on ${boxAddress}: it has ${hooks.join(' and ')}, which would set up or clear data on a real box. A demo drives the box as it is.`;
}

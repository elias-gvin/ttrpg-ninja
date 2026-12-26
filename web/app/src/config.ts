/** Only this origin's deployment script controls availability. URLs carry preferences. */
const defaults = {
  peerSync: false, browserRecording: false, musicExtension: false, boardAnnotations: false,
  adaptiveBitrate: false, liveStreamReconfiguration: false, sfu: false,
};

interface Config {
  sfu?: { whip?: string; whep?: string };
  feedback?: { url?: string; email?: string };
  features?: Partial<typeof defaults>;
}
declare global { interface Window { tableConfig?: Config } }

export function readFeatures(input?: Config['features']) {
  const values = { ...defaults };
  for (const key of Object.keys(defaults) as (keyof typeof defaults)[]) {
    const value = input?.[key];
    if (value !== undefined) values[key] = value === true;
  }
  return Object.freeze(values);
}

export const config = typeof window !== 'undefined' ? window.tableConfig ?? {} : {};
export const features = readFeatures(config.features);

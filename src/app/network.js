/* How well the TV itself is connected: signal strength plus a real test, connections to the router. */
const ROUNDS = 2;

/* `level` is 1 to 5 or 0 if unknown, `tries` holds milliseconds or null for each try, newest last.
   `answers` tells whether the router has ever answered; some never do, which says nothing about the Wi-Fi. */
export function rate({ level, tries, answers }) {
  const lost = answers && tries.length ? tries.filter((ms) => ms === null).length / tries.length : 0;
  if (lost === 1) return 'down';
  if ((level && level <= 2) || lost > 0.25) return 'weak';
  if (level === 3 || lost) return 'fair';
  return level || (answers && tries.length) ? 'good' : '';
}

const ask = (name) => { try { return webapis.network[name](); } catch (e) { return undefined; } };

/* undefined if the TV does not tell, '' if it has none */
export function tvIp() {
  const ip = ask('getIp');
  if (ip === undefined) return undefined;
  return /^\d+(\.\d+){3}$/.test(ip) && ip !== '0.0.0.0' ? ip : '';
}

let gateway = '';
let answers = false;
let rounds = [];

/* `ping` tries to reach an address several times. The result has no state if there is nothing to say, as with a cable. */
export async function checkNetwork(ping) {
  const type = ask('getActiveConnectionType'); // 0 none, 1 Wi-Fi, 2 mobile, 3 cable
  if (type === 0) { rounds = []; return { state: 'down', level: 0 }; }
  if (type !== 1) return { state: '', level: 0 };
  const address = ask('getGateway') || '';
  if (address !== gateway) { gateway = address; answers = false; rounds = []; }
  if (gateway) {
    const tries = await ping(gateway).catch(() => []);
    if (tries.some((ms) => ms !== null)) answers = true;
    if (tries.length) rounds = rounds.concat([tries]).slice(-ROUNDS);
  }
  const level = Math.max(0, Math.min(5, Number(ask('getWiFiSignalStrengthLevel')) || 0));
  return { state: rate({ level, tries: [].concat(...rounds), answers }), level };
}

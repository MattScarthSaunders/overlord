import Bonjour from 'bonjour-service';

const HOST = 'igor.local';

/** Advertise this desk gateway so pucks can find it after DHCP moves the IP. */
export function advertiseGateway(port: number): () => void {
  if (process.env.HAND_MDNS === '0') return () => {};
  const bonjour = new Bonjour(undefined, (err: Error) => {
    console.warn(`[gateway] mdns ${err.message}`);
  });
  bonjour.publish({
    name: 'Igor',
    type: 'igor',
    protocol: 'tcp',
    port,
    host: HOST,
    txt: { path: '/device' },
  });
  console.log(`[gateway] mdns ${HOST} _igor._tcp :${port}`);
  console.log(`[gateway] puck ws://igor.local:${port}/device`);
  return () => {
    bonjour.unpublishAll();
    bonjour.destroy();
  };
}

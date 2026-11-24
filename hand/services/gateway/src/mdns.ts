import Bonjour from 'bonjour-service';

const HOST = 'hexi.local';

/** Advertise this desk gateway so pucks can find it after DHCP moves the IP. */
export function advertiseGateway(port: number): () => void {
  if (process.env.HAND_MDNS === '0') return () => {};
  const bonjour = new Bonjour(undefined, (err: Error) => {
    console.warn(`[gateway] mdns ${err.message}`);
  });
  bonjour.publish({
    name: 'Hexi',
    type: 'hexi',
    protocol: 'tcp',
    port,
    host: HOST,
    txt: { path: '/device' },
  });
  console.log(`[gateway] mdns ${HOST} _hexi._tcp :${port}`);
  console.log(`[gateway] puck ws://hexi.local:${port}/device`);
  return () => {
    bonjour.unpublishAll();
    bonjour.destroy();
  };
}

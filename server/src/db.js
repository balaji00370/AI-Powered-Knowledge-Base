import dns from 'node:dns';
import mongoose from 'mongoose';

export function connectDb(uri) {
  // Some Windows setups point Node at a local DNS resolver that refuses the SRV
  // lookup behind mongodb+srv:// URLs. DNS_SERVERS overrides it.
  const servers = process.env.DNS_SERVERS?.split(',').map((s) => s.trim()).filter(Boolean);
  if (servers?.length) dns.setServers(servers);
  return mongoose.connect(uri);
}

export const bucket = () => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'files' });

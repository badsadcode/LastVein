// What the village asked for, and how a delivery measures up. There is no failing: a short
// delivery is still welcome, and the elder says what is still needed.

import { raftStats } from './raft';
import type { LogBody } from './logs';

export interface Commission {
  from: string;
  title: string;
  text: string;
  beams: number;
  beamLength: number;
}

export const MEETING_HOUSE: Commission = {
  from: 'Elder Nkasa of Bosambe',
  title: 'Beams for the meeting house',
  text: 'Kito, the meeting house needs new roof beams before the rains. Bring three logs of good hardwood — mahogany or iroko — each at least five strides long. The great trees grow at the old landing upriver, where the red cloth hangs.',
  beams: 3,
  beamLength: 5,
};

export interface Delivery {
  beams: number;
  value: number;
  logs: number;
  complete: boolean;
  reply: string;
}

export function judge(c: Commission, logs: LogBody[]): Delivery {
  const st = raftStats(logs, c.beamLength);
  const complete = st.beams >= c.beams;
  const extra = st.logs - Math.min(st.logs, st.beams);
  const reply = complete
    ? `"${st.beams} beams, straight and sound! Well done, Kito. The roof will stand for my grandchildren's grandchildren."${extra ? ` The rest of the timber goes to the canoe yard.` : ''}`
    : st.beams > 0
      ? `"${st.beams} good beam${st.beams > 1 ? 's' : ''} — a fine start. We still need ${c.beams - st.beams} more before the rains."`
      : `"Good timber for the canoe yard. But for the roof we still need hardwood beams, five strides long."`;
  return { beams: st.beams, value: st.value, logs: st.logs, complete, reply };
}

// The fit scorer lives with the server code so the feed can be ranked the same way later.
export { COUNTRIES, fitLabel, scoreJob, WORK_COUNTRIES, type Fit, type JobSignals, type Reason, type Seeker } from '../../../../supabase/functions/_shared/match.ts';
export { RESUME, resumeStreams, STREAMS, streamFit, streamLabel, wantedStreams } from '../../../../supabase/functions/_shared/streams.ts';

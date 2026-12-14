import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { fetchProfile } from './api';
import { scoreJob, type Fit, type Seeker } from './fit';
import { fetchResume } from './resume';
import type { Job } from './types';

/**
 * The signed-in student as the matcher sees them: proofed skills, class year,
 * remote preference and degrees. Refreshed whenever the screen regains focus,
 * so a freshly proofed resume shows up in the scores right away.
 */
export function useSeeker() {
  const [seeker, setSeeker] = useState<Seeker | null | undefined>(undefined);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      Promise.all([fetchProfile(), fetchResume().catch(() => null)])
        .then(([p, r]) => {
          if (!alive) return;
          setSeeker({
            skills: p.skills ?? [],
            gradYear: p.grad_year,
            remoteOk: p.remote_ok,
            locations: p.locations ?? [],
            workCountries: p.work_countries ?? [],
            openAbroad: p.open_abroad,
            needsSponsorship: p.needs_sponsorship,
            streams: p.streams ?? [],
            degrees: r?.parsed?.education.map((e) => e.degree ?? '').filter(Boolean) ?? [],
          });
        })
        .catch(() => alive && setSeeker(null));
      return () => {
        alive = false;
      };
    }, []),
  );

  return seeker;
}

/** Fit for each job (null score when the student hasn't proofed a resume yet). */
export function useFits(jobs: Job[], seeker: Seeker | null | undefined) {
  return useMemo(() => {
    const m = new Map<string, Fit>();
    if (!seeker) return m;
    for (const j of jobs) m.set(j.id, scoreJob(j, seeker));
    return m;
  }, [jobs, seeker]);
}

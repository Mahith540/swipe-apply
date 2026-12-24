import type { JobSignals } from './fit';

export type JobLevel = 'internship' | 'new_grad';
export type SwipeDir = 'left' | 'right' | 'up';
export type AppStatus =
  | 'queued' | 'tailoring' | 'ready' | 'submitting' | 'applied' | 'needs_user'
  | 'viewed' | 'interview' | 'offer' | 'rejected' | 'failed';

export interface Job {
  id: string;
  company_name: string;
  ats: 'greenhouse' | 'lever' | 'ashby' | 'smartrecruiters' | 'kula' | 'workday' | 'himalayas';
  title: string;
  level: JobLevel;
  location: string | null;
  remote: boolean;
  description: string | null;
  apply_url: string;
  grad_years: number[];
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  posted_at: string | null;
  /** Precomputed by the ingester; lets the app score instantly and identically to the server. */
  signals?: JobSignals | null;
}

export interface Application {
  id: string;
  status: AppStatus;
  method: 'auto' | 'guided' | null;
  submitted_at: string | null;
  created_at: string;
  job: Job;
}

export interface Profile {
  id: string;
  full_name: string | null;
  grad_year: number | null;
  job_levels: JobLevel[];
  remote_ok: boolean;
  skills: string[];
  locations: string[];
  /** ISO codes of countries they can work in without a visa, e.g. ['IN']. */
  work_countries: string[];
  /** Show jobs abroad that would need a work visa? */
  open_abroad: boolean | null;
  /** Legacy (US-only onboarding). */
  needs_sponsorship: boolean | null;
  /** Legacy (US-only onboarding). */
  work_authorization: WorkAuth | null;
  onboarded_at: string | null;
  /** Streams they want ("backend", "data"…, or "resume" = match my resume). Empty = no preference. */
  streams: string[];
}

/** Legacy (US-only onboarding). */
export type WorkAuth = 'citizen_or_pr' | 'student_visa' | 'other_visa' | 'outside_us';

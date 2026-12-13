import type { Job } from './types';

const job = (p: Partial<Job> & Pick<Job, 'id' | 'company_name' | 'title'>): Job => ({
  ats: 'greenhouse',
  level: 'internship',
  location: null,
  remote: false,
  description: null,
  apply_url: 'https://example.com',
  grad_years: [],
  salary_min: null,
  salary_max: null,
  salary_currency: null,
  posted_at: new Date().toISOString(),
  ...p,
});

/** Sample cards for demo mode (no Supabase configured). */
export const DEMO_JOBS: Job[] = [
  job({
    id: 'd1', company_name: 'Razorpay', title: 'SDE Intern (6 months, 2027 batch)',
    location: 'Bengaluru, India', grad_years: [2027],
    salary_min: 50000, salary_max: 60000, salary_currency: 'INR/mo',
    description: 'Build payment APIs used by millions of Indian businesses. You will ship to production in your first month with a mentor.\n\n• B.Tech / B.E. in CS or related, 2027 batch\n• Strong in Java or Go, and Data Structures\n• SQL and REST APIs\n• Nice to have: React, AWS',
  }),
  job({
    id: 'd2', company_name: 'Swiggy', title: 'Software Development Engineer I', level: 'new_grad',
    ats: 'smartrecruiters', location: 'Bengaluru, India', grad_years: [2026, 2027],
    salary_min: 1800000, salary_max: 2400000, salary_currency: 'INR',
    description: 'Work on the systems behind food and grocery delivery across 600+ cities.\n\n• 0-1 years of experience; freshers welcome\n• Python or Java, Data Structures, SQL\n• Familiarity with Docker and AWS is a plus',
  }),
  job({
    id: 'd3', company_name: 'Hevo Data', title: 'Associate SDE', level: 'new_grad',
    ats: 'lever', location: 'Bangalore, India', grad_years: [2026, 2027],
    description: 'Build the pipelines that move data into Snowflake and BigQuery. Java, TypeScript, Python, REST APIs. OOP fundamentals preferred.',
  }),
  job({
    id: 'd4', company_name: 'Paytm', title: 'Product Design Intern',
    ats: 'lever', location: 'Noida, Uttar Pradesh', grad_years: [2027],
    salary_min: 25000, salary_max: 25000, salary_currency: 'INR/mo',
    description: 'Design flows for UPI and bill payments. Figma, user research, prototyping.',
  }),
  job({
    id: 'd5', company_name: 'Notion', title: 'Software Engineer Intern (Summer 2027)',
    ats: 'ashby', location: 'San Francisco, CA', grad_years: [2027, 2028],
    salary_min: 55, salary_max: 60, salary_currency: 'USD/hr',
    description: 'Build features used by millions. You will ship code in your first week, pair with a mentor, and own a project end to end.\n\n• Pursuing a BS/MS in CS or related field\n• Graduating Dec 2027 – Jun 2028\n• Experience with TypeScript or React a plus',
  }),
  job({
    id: 'd6', company_name: 'Sarvam AI', title: 'Machine Learning Intern',
    ats: 'ashby', location: 'Bengaluru, India', grad_years: [2027, 2028],
    description: 'Train and evaluate Indic language models. PyTorch, Python, Machine Learning, NLP.',
  }),
];

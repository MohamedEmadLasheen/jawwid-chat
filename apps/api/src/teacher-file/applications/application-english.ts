/**
 * PD-96 (2026-12-29): the English of the public application pages. The Arabic stays the default and the source of truth.
 * Resolution for anything an applicant reads: the English a staff member typed in the settings (the *_en columns), else the
 * English here (the seeded questions, jobs and stages), else the Arabic. Never a blank.
 * The Surat Hud verse itself stays in Arabic (the instruction around it is English).
 */
export type Lang = 'ar' | 'en';
export const langOf = (v: unknown): Lang => (v === 'en' ? 'en' : 'ar');

export const STEPS_EN: Record<number, string> = { 1: 'About you', 2: 'Experience and qualifications', 3: 'Your teaching style', 4: 'When you can work' };
export const HIRING_STEPS_EN: Record<number, string> = { 1: 'About you', 2: 'Your experience', 3: 'AI and your voice', 4: 'Your time and salary' };

interface Q { label: string; help?: string | null }
/** Teachers' form. */
export const TEACHER_Q_EN: Record<string, Q> = {
  name: { label: 'Full name' },
  whatsapp: { label: 'WhatsApp number', help: 'With the country code, e.g. 20100…' },
  email: { label: 'Email address', help: 'We will send your application tracking link here' },
  country: { label: 'Country you live in' },
  age: { label: 'Age' },
  subject: { label: 'Subject you want to teach' },
  qualification: { label: 'Education', help: 'e.g. a bachelor’s in education, Al-Azhar…' },
  ijazas: { label: 'Ijazas and certificates', help: 'Photos or PDF files; you can also add links' },
  experience_years: { label: 'Years of teaching experience' },
  gulf_experience_years: { label: 'Years of experience teaching Gulf students', help: 'At least one year' },
  taught_children: { label: 'Have you taught children before?' },
  taught_online: { label: 'Have you taught online before?' },
  dialect: { label: 'Which style do you teach in?' },
  quran_voice: { label: 'Voice recording of Surat Hud', help: 'Record Surat Hud, starting from the verse “وقال اركبوا فيها بسم الله مجريها ومرساها” to the end of that page' },
  audience_pref: { label: 'Who do you prefer to teach?' },
  intro_voice_ar: { label: 'Voice recording in Arabic', help: 'Record your voice in Arabic: introduce yourself and explain a simple idea from your subject to a child (about a minute).' },
  intro_voice_en: { label: 'Voice recording in English', help: 'Record your voice in English: introduce yourself and explain a simple idea from your subject to a child (about a minute).' },
  also_arabic: { label: 'Do you also teach Arabic Language?' },
  also_arabic_note: { label: 'Note about teaching Arabic Language (optional)', help: 'Example: young children only' },
  also_islamic: { label: 'Do you also teach Islamic Studies?' },
  also_islamic_note: { label: 'Note about teaching Islamic Studies (optional)', help: 'Example: young children only' },
  video: { label: 'A short video of you teaching', help: 'One to five minutes. Upload the video or paste its link' },
  interactive_tools: { label: 'The modern interactive tools you use in your sessions or lessons', help: 'List the tools and how you use them with the child' },
  work_type: { label: 'The kind of work that suits you' },
  availability: { label: 'Your available times', help: 'Write the days and hours, in Cairo time' },
  laptop: { label: 'Do you have a laptop?' },
};
/** Staff form (and its marketing / manager additions). */
export const STAFF_Q_EN: Record<string, Q> = {
  name: { label: 'Full name' },
  whatsapp: { label: 'Mobile number', help: 'With the country code, e.g. 20100…' },
  email: { label: 'Email address', help: 'We will send your application tracking link here' },
  country: { label: 'Country you live in' },
  age: { label: 'Age' },
  experience: { label: 'Your previous experience', help: 'Tell us where you worked and what you did there' },
  cv: { label: 'CV', help: 'A PDF or an image; you can also add a link' },
  work_samples: { label: 'Samples of your previous work', help: 'Images or PDF files; you can also add links' },
  largest_team: { label: 'The largest team you managed', help: 'How many people, and in what field?' },
  hard_situation: { label: 'A hard situation you faced as a manager', help: 'What was it, and how did you solve it?' },
  ai_use: { label: 'Do you use artificial intelligence (AI) in your work?' },
  ai_tools: { label: 'Which tools do you use?' },
  ai_purpose: { label: 'What do you use them for?' },
  ai_example: { label: 'A real example where you used AI', help: 'A picture, a file or a link' },
  voice: { label: 'Record your voice introducing yourself', help: 'A short recording from your phone, or upload an audio file' },
  video: { label: 'A short video introducing yourself (preferred)', help: 'Optional, but it helps us a lot. Upload the video or paste its link' },
  availability: { label: 'Your available times', help: 'Write the days and hours, in Cairo time' },
  salary: { label: 'Expected salary', help: 'Write the amount and the currency' },
  start_date: { label: 'When can you start?' },
};
/** Choice labels by question key then value. */
export const OPTIONS_EN: Record<string, Record<string, string>> = {
  // the subject choice reads the subjects table (application-subjects.ts); this is only the fallback
  subject: { quran: 'Holy Quran', arabic: 'Arabic Language', islamic_studies: 'Islamic Studies', math: 'Mathematics', english: 'English Language', science: 'Science', biology: 'Biology', chemistry: 'Chemistry', physics: 'Physics', geography: 'Geography', history: 'History', national_education: 'National Education' },
  audience_pref: { arabs: 'Arabs', non_arabs: 'Non-Arabs', both: 'Both' },
  dialect: { khaliji: 'Gulf dialect', fusha: 'Modern Standard Arabic' },
  work_type: { full_time: 'Full time', part_time: 'Part time', hourly: 'By the hour' },
};
export const DEPT_EN: Record<string, string> = { follow: 'Operations', sales: 'Sales', teachers: 'Teachers', marketing: 'Marketing', accounts: 'Accounts', programming: 'Programming' };
export const JOB_EN: Record<string, string> = {
  'follow-supervisor': 'Operations supervisor',
  'sales-supervisor': 'Sales supervisor',
  'teachers-supervisor': 'Teachers supervisor',
  'content-creator': 'Content creator',
  designer: 'Graphic designer',
  'motion-graphics': 'Motion graphics designer',
  'voice-over': 'Voice-over artist',
  'video-editing': 'Video editor',
  'media-buying': 'Media buyer',
  accounts: 'Accountant',
  programming: 'Programmer',
  'manager-follow': 'Operations department manager',
  'manager-sales': 'Sales department manager',
  'manager-teachers': 'Teachers department manager',
  'manager-marketing': 'Marketing department manager',
  'manager-accounts': 'Accounts department manager',
  'manager-programming': 'Programming department manager',
};
export const STAGE_EN: Record<string, string> = {
  received: 'Waiting for review',
  practical_task: 'Practical task',
  first_interview: 'First interview',
  second_interview: 'Second interview',
  training: 'In training',
  management_meeting: 'Management meeting',
  probation: 'On probation',
  contract: 'Contract',
  rejected: 'Not accepted',
};
export const CLOSED_EN = 'Applications are closed for now';

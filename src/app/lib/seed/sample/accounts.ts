/**
 * The sample cast: one named identity per testing story.
 *
 * Each account owns a distinct slice of the dataset so that signing in as two
 * people of the same role still shows different things (row-level security is
 * per person for inspectors, per role for everyone else). Passwords are
 * deliberately public test values; set SAMPLE_ACCOUNT_PASSWORD to replace all
 * of them in an environment where that matters.
 */

export type SampleRole = 'admin' | 'engineer' | 'inspector' | 'viewer'

export type AccountKey =
  | 'admin'
  | 'opsAdmin'
  | 'sarah'
  | 'david'
  | 'paolo'
  | 'alex'
  | 'juan'
  | 'mika'
  | 'bea'
  | 'ramon'
  | 'carmen'
  | 'lgu'

export interface SampleAccount {
  key: AccountKey
  email: string
  fullName: string
  role: SampleRole
  department: string
  phone: string
  isActive: boolean
  /** Days before the seed run that the account was created. */
  joinedDaysAgo: number
  /** One line: what this identity is for. Shown on the login picker. */
  story: string
  /** What to try when signed in as this identity. */
  tryThis: string[]
}

const DEFAULT_PASSWORDS: Record<SampleRole, string> = {
  admin: 'AdminPassword123!',
  engineer: 'EngineerPassword123!',
  inspector: 'InspectorPassword123!',
  viewer: 'ViewerPassword123!',
}

export const SAMPLE_ACCOUNTS: SampleAccount[] = [
  {
    key: 'admin',
    email: 'admin@eprop.local',
    fullName: 'System Administrator',
    role: 'admin',
    department: 'Platform Governance & IT Operations',
    phone: '+63 2 8800 1000',
    isActive: true,
    joinedDaysAgo: 540,
    story: 'Platform admin: users, master data, hazard layers, storage, audit log.',
    tryThis: [
      'Settings → Users: change Bea Lim to engineer and back; deactivate and reactivate an account.',
      'Settings → Audit log: a year and a half of backdated activity by every identity.',
      'Settings → Storage: archived evidence copies and one orphaned object.',
      'Environmental: hazard layers on every site, plus a global fault trace.',
    ],
  },
  {
    key: 'opsAdmin',
    email: 'ops.admin@eprop.local',
    fullName: 'Maria Santos',
    role: 'admin',
    department: 'IT Operations',
    phone: '+63 917 555 0101',
    isActive: true,
    joinedDaysAgo: 300,
    story: 'Second admin. Admins can manage each other but cannot demote themselves.',
    tryThis: ['Settings → Users: try to remove your own admin role (refused), then change the other admin.'],
  },
  {
    key: 'sarah',
    email: 'engineer@eprop.local',
    fullName: 'Engr. Sarah Jenkins, PE',
    role: 'engineer',
    department: 'Structural Risk Assessment',
    phone: '+63 917 555 0201',
    isActive: true,
    joinedDaysAgo: 530,
    story: 'Lead engineer: signs reports, owns most maintenance work, reviews findings.',
    tryThis: [
      'Dashboard: overdue and due-soon maintenance assigned to you.',
      'Reports: sign the draft recommendation on RPT-SMP-006, then complete the report.',
      'Document: verify or reject pending AI findings on Bayview Tower.',
    ],
  },
  {
    key: 'david',
    email: 'reviewer.engineer@eprop.local',
    fullName: 'Engr. David Chen, SE',
    role: 'engineer',
    department: 'Engineering Validation & Review',
    phone: '+63 917 555 0202',
    isActive: true,
    joinedDaysAgo: 470,
    story: 'Reviewer: reports waiting in review, annotations waiting for approval.',
    tryThis: [
      'Annotate: approve or reject submitted annotations (approved ones freeze).',
      'Reports: four reports are in review; two carry cost estimates flagged as far from the reference table.',
    ],
  },
  {
    key: 'paolo',
    email: 'geotech.engineer@eprop.local',
    fullName: 'Engr. Paolo Reyes',
    role: 'engineer',
    department: 'Geotechnical & Environmental',
    phone: '+63 917 555 0203',
    isActive: true,
    joinedDaysAgo: 400,
    story: 'Geotechnical engineer: boreholes, settlement monitoring, environmental risk.',
    tryThis: [
      'Environmental: compare liquefaction and flood exposure across sites.',
      'Document → Structural: QC Heritage Library settlement has crossed "action required".',
    ],
  },
  {
    key: 'alex',
    email: 'inspector@eprop.local',
    fullName: 'Alex Rivera',
    role: 'inspector',
    department: 'Field Inspection',
    phone: '+63 917 555 0301',
    isActive: true,
    joinedDaysAgo: 520,
    story: 'Busiest inspector: three sites, draft annotations, unread engineer comments.',
    tryThis: [
      'Document: you only see your own inspections plus the two unassigned ones.',
      'Annotate: finish your draft annotations and submit them for review.',
      'Comments: Sarah has left questions on your photos.',
    ],
  },
  {
    key: 'juan',
    email: 'field.inspector@eprop.local',
    fullName: 'Juan dela Cruz',
    role: 'inspector',
    department: 'Field Inspection',
    phone: '+63 917 555 0302',
    isActive: true,
    joinedDaysAgo: 430,
    story: 'Shares Bayview Tower with Alex, so you can compare what each inspector sees.',
    tryThis: ['Document → Bayview Tower: Alex’s inspections on the same site are not visible to you.'],
  },
  {
    key: 'mika',
    email: 'ar.inspector@eprop.local',
    fullName: 'Mika Ong',
    role: 'inspector',
    department: 'Field Inspection — AR Capture',
    phone: '+63 917 555 0303',
    isActive: true,
    joinedDaysAgo: 260,
    story: 'AR specialist: sessions, anchors and printed-reference captures with a metric scale.',
    tryThis: ['AR: review saved sessions and anchors; captures carry a millimetre scale.'],
  },
  {
    key: 'bea',
    email: 'new.inspector@eprop.local',
    fullName: 'Bea Lim',
    role: 'inspector',
    department: 'Field Inspection',
    phone: '+63 917 555 0304',
    isActive: true,
    joinedDaysAgo: 6,
    story: 'Joined this week with no records: empty states and unassigned work only.',
    tryThis: ['Document: only the two unassigned inspections appear; start your first one.'],
  },
  {
    key: 'ramon',
    email: 'former.inspector@eprop.local',
    fullName: 'Ramon Cruz',
    role: 'inspector',
    department: 'Field Inspection (former)',
    phone: '+63 917 555 0305',
    isActive: false,
    joinedDaysAgo: 545,
    story: 'Deactivated account: sign-in is refused, but past inspections keep the name.',
    tryThis: ['Sign in: refused with "Your account is inactive". As an admin, reactivate the account in Settings → Users and try again.'],
  },
  {
    key: 'carmen',
    email: 'viewer@eprop.local',
    fullName: 'Carmen Villanueva',
    role: 'viewer',
    department: 'Owner’s Representative — Northgate Holdings',
    phone: '+63 917 555 0401',
    isActive: true,
    joinedDaysAgo: 200,
    story: 'Read-only client: completed reports only.',
    tryThis: ['Reports: only completed reports are listed; drafts and reviews stay hidden.'],
  },
  {
    key: 'lgu',
    email: 'lgu.viewer@eprop.local',
    fullName: 'Engr. Rosa Bautista',
    role: 'viewer',
    department: 'City Building Official’s Office',
    phone: '+63 2 8646 2000',
    isActive: true,
    joinedDaysAgo: 120,
    story: 'Second read-only account, for a regulator reviewing signed reports.',
    tryThis: ['Reports: open a completed report and print it.'],
  },
]

export const ACCOUNT_BY_KEY = Object.fromEntries(SAMPLE_ACCOUNTS.map((account) => [account.key, account])) as Record<
  AccountKey,
  SampleAccount
>

export function samplePassword(account: Pick<SampleAccount, 'role'>): string {
  const override = process.env.SAMPLE_ACCOUNT_PASSWORD?.trim()
  return override && override.length >= 8 ? override : DEFAULT_PASSWORDS[account.role]
}

export function hasPasswordOverride(): boolean {
  const override = process.env.SAMPLE_ACCOUNT_PASSWORD?.trim()
  return Boolean(override && override.length >= 8)
}

/** What the login picker may show. Passwords only when they are the public defaults. */
export interface SampleLoginCard {
  email: string
  fullName: string
  role: SampleRole
  department: string
  story: string
  isActive: boolean
  password: string | null
}

export function sampleLoginCards(): SampleLoginCard[] {
  const showPasswords = !hasPasswordOverride()
  return SAMPLE_ACCOUNTS.map((account) => ({
    email: account.email,
    fullName: account.fullName,
    role: account.role,
    department: account.department,
    story: account.story,
    isActive: account.isActive,
    password: showPasswords ? DEFAULT_PASSWORDS[account.role] : null,
  }))
}

/** A reference to an account, resolved to a real user id when the dataset is written. */
export type ActorRef = `acct:${AccountKey}`
export const actor = (key: AccountKey): ActorRef => `acct:${key}`
export const isActorRef = (value: unknown): value is ActorRef =>
  typeof value === 'string' && value.startsWith('acct:') && (value.slice(5) as AccountKey) in ACCOUNT_BY_KEY

/**
 * Sample data is written with the service-role key and its accounts have public
 * passwords, so both the seed and the login picker are an explicit
 * per-environment opt-in rather than something inferred from the host.
 */
export function sampleSeedingAllowed(env: Record<string, string | undefined> = process.env as Record<string, string | undefined>): boolean {
  return env.SEED_SAMPLE_DATA === '1'
}

// Plain-English summaries of the DPDP Act, 2023 and the DPDP Rules, 2025.
// These are summaries for engineers, not legal text. Every citation Niyam shows
// (from rules or from the AI) must resolve to an id in this table, otherwise it
// is dropped. Verify against the official gazette before relying on them.

export const SOURCES = {
  act: 'Digital Personal Data Protection Act, 2023 (Act No. 22 of 2023)',
  rules: 'Digital Personal Data Protection Rules, 2025 (notified November 2025; phased over 18 months)',
};

export const CORPUS = {
  'S2': { title: 'Definitions', source: 'act',
    text: 'Defines personal data (any data about an identifiable individual), Data Principal (the person; for a child, includes the parent or lawful guardian), Data Fiduciary (decides purpose and means), Data Processor (processes on behalf of a fiduciary) and personal data breach.' },
  'S4': { title: 'Grounds for processing', source: 'act',
    text: 'Personal data may be processed only for a lawful purpose, with the Data Principal\'s consent or for certain legitimate uses.' },
  'S5': { title: 'Notice', source: 'act',
    text: 'Every request for consent must come with a notice telling the person what personal data is collected, for what purpose, and how to withdraw consent or complain to the Board.' },
  'S6': { title: 'Consent', source: 'act',
    text: 'Consent must be free, specific, informed, unconditional and unambiguous, limited to the data necessary for the stated purpose, and as easy to withdraw as to give. The fiduciary must be able to prove consent was given.' },
  'S8(1)': { title: 'Fiduciary is responsible', source: 'act',
    text: 'The Data Fiduciary is responsible for complying with the Act, including for processing done by its Data Processors.' },
  'S8(2)': { title: 'Processors only under a valid contract', source: 'act',
    text: 'A Data Fiduciary may share personal data with a Data Processor only under a valid contract.' },
  'S8(4)': { title: 'Technical and organisational measures', source: 'act',
    text: 'The fiduciary must implement appropriate technical and organisational measures to ensure effective compliance.' },
  'S8(5)': { title: 'Reasonable security safeguards', source: 'act',
    text: 'The fiduciary must protect personal data in its possession or under its control, including processing by processors, by taking reasonable security safeguards to prevent a personal data breach.' },
  'S8(6)': { title: 'Breach intimation', source: 'act',
    text: 'In the event of a personal data breach, the fiduciary must inform the Data Protection Board and each affected Data Principal.' },
  'S8(7)': { title: 'Erasure when purpose is served', source: 'act',
    text: 'Unless retention is required by law, personal data must be erased when consent is withdrawn or when it is reasonable to assume the purpose is no longer served, and processors must erase it too.' },
  'S8(9)': { title: 'Published contact', source: 'act',
    text: 'The fiduciary must publish the business contact information of a Data Protection Officer or a person who can answer questions about processing.' },
  'S8(10)': { title: 'Grievance redressal', source: 'act',
    text: 'The fiduciary must establish an effective mechanism to redress the grievances of Data Principals.' },
  'S9(1)': { title: 'Verifiable parental consent', source: 'act',
    text: 'Before processing a child\'s personal data (under 18), the fiduciary must obtain verifiable consent of the parent or lawful guardian.' },
  'S9(3)': { title: 'No tracking of children', source: 'act',
    text: 'A fiduciary must not undertake tracking or behavioural monitoring of children or targeted advertising directed at children.' },
  'S11': { title: 'Right to access information', source: 'act',
    text: 'A Data Principal can obtain a summary of their personal data being processed and the processing activities, and the identities of others it was shared with.' },
  'S12': { title: 'Right to correction and erasure', source: 'act',
    text: 'A Data Principal can ask for their personal data to be corrected, completed, updated or erased.' },
  'S13': { title: 'Right of grievance redressal', source: 'act',
    text: 'A Data Principal has the right to readily available means of grievance redressal from the fiduciary, to be used before approaching the Board.' },
  'S16': { title: 'Transfer outside India', source: 'act',
    text: 'The Central Government may restrict transfer of personal data to notified countries or territories.' },
  'S33': { title: 'Penalties', source: 'act',
    text: 'The Board may impose penalties listed in the Schedule: up to Rs 250 crore for failing to take reasonable security safeguards, up to Rs 200 crore for failing to notify a breach, up to Rs 200 crore for breaching obligations relating to children, and up to Rs 50 crore for other breaches.' },
  'R3': { title: 'Notice contents', source: 'rules',
    text: 'The notice must be understandable independently of other information, list the personal data and the specific purposes, and give a link to withdraw consent, exercise rights and complain to the Board.' },
  'R6': { title: 'Reasonable security safeguards', source: 'rules',
    text: 'Minimum safeguards include encryption, obfuscation, masking or virtual tokens; access control; logs and monitoring to detect unauthorised access; backups for continuity; and retaining logs for at least one year, with matching clauses in processor contracts.' },
  'R7': { title: 'Breach intimation timeline', source: 'rules',
    text: 'On becoming aware of a breach the fiduciary must inform each affected Data Principal and the Board without delay, and give the Board a detailed report within 72 hours (or a longer period the Board allows on written request) covering facts, cause, mitigation, the person responsible if known, remedial steps and the notices sent to Data Principals.' },
  'R8': { title: 'Erasure timelines', source: 'rules',
    text: 'For notified classes of large fiduciaries, personal data must be erased after a set period of inactivity, with at least 48 hours\' notice to the Data Principal before erasure.' },
  'R9': { title: 'Contact information', source: 'rules',
    text: 'The fiduciary must prominently publish, on its website or app, the contact of its DPO or the person able to answer questions, and mention it in every response to a Data Principal.' },
  'R10': { title: 'Verifiable consent for children', source: 'rules',
    text: 'The fiduciary must adopt measures to verify that the person giving consent for a child is an identifiable adult parent, using reliable identity and age details or a virtual token.' },
  'R14': { title: 'Exercising rights', source: 'rules',
    text: 'The fiduciary must publish on its website or app the means by which a Data Principal can make requests for access, correction and erasure, and the identifiers needed.' },
};

export function cite(id) {
  const c = CORPUS[id];
  if (!c) return null;
  const label = id.startsWith('R') ? `Rule ${id.slice(1)}` : `Section ${id.slice(1)}`;
  return { id, label, title: c.title, text: c.text, source: SOURCES[c.source] };
}

// Keep only citations that exist in the corpus. Used to ground AI output.
export function verifyCitations(ids) {
  const ok = [], dropped = [];
  for (const raw of ids || []) {
    const id = String(raw).trim().replace(/^Section\s*/i, 'S').replace(/^Rule\s*/i, 'R').replace(/\s+/g, '');
    (CORPUS[id] ? ok : dropped).push(CORPUS[id] ? id : raw);
  }
  return { ok, dropped };
}

export const PENALTY = {
  security: 250, breach: 200, children: 200, other: 50, // Rs crore ceilings from the Schedule
};

/** How each connectable app looks. The API says which there are; one it adds gets a plug. */
const ICONS: Record<string, string> = {
  notion: 'logos:notion-icon',
  evernote: 'simple-icons:evernote',
  granola: 'ph:notepad-duotone',
  fireflies: 'ph:microphone-stage-duotone',
  todoist: 'logos:todoist-icon',
  ticktick: 'simple-icons:ticktick',
  clickup: 'logos:clickup',
  monday: 'logos:monday-icon',
  linear: 'logos:linear-icon',
  atlassian: 'logos:atlassian',
  calendly: 'simple-icons:calendly',
  dropbox: 'logos:dropbox',
  airtable: 'logos:airtable',
  canva: 'simple-icons:canva',
  miro: 'logos:miro-icon',
  strava: 'simple-icons:strava',
  kiwi: 'ph:airplane-takeoff-duotone',
  trivago: 'simple-icons:trivago',
  paypal: 'logos:paypal',
  zapier: 'logos:zapier-icon',
  linkedin: 'logos:linkedin-icon',
  instagram: 'logos:instagram-icon',
};

export const connectorIcon = (id: string) => ICONS[id] ?? 'ph:plug-duotone';

/** Panel order. A category the API adds later goes last. */
export const CONNECTOR_CATEGORIES = [
  'social',
  'notes',
  'tasks',
  'files',
  'life',
  'money',
  'more',
] as const;

import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export const APP_URL = 'https://app.clicklore.com';
export const GITHUB_URL = 'https://github.com/clicklore/clicklore';
export const NPM_URL = 'https://www.npmjs.com/org/clicklore';

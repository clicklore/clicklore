import { redirect } from 'next/navigation';
import { getProjects } from '@/lib/project';

export default async function Home() {
  const first = (await getProjects())[0];
  redirect(first ? `/p/${first.id}` : '/onboarding');
}

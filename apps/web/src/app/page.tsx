import type { ProjectsResponse } from '@clicklore/protocol/api';
import { redirect } from 'next/navigation';
import { apiFetch } from '@/lib/api';

export default async function Home() {
  const { projects } = await apiFetch<ProjectsResponse>('/api/projects');
  const first = projects[0];
  redirect(first ? `/p/${first.id}` : '/onboarding');
}

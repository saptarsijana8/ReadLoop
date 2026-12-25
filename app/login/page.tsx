import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth/auth-form';
import { isDemoConfigured } from '@/lib/demo';
import { sanitizeRedirectPath } from '@/lib/utils';

export const metadata: Metadata = {
  title: 'Sign in',
  description: 'Sign in to ReadLoop to see your shelf, lessons and due reviews.',
};

interface LoginPageProps {
  searchParams: { next?: string; error?: string };
}

export default function LoginPage({ searchParams }: LoginPageProps) {
  return (
    <AuthForm
      mode="login"
      next={sanitizeRedirectPath(searchParams.next)}
      callbackError={searchParams.error === 'auth_callback'}
      demoAvailable={isDemoConfigured()}
    />
  );
}

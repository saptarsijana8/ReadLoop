import type { Metadata } from 'next';
import { AuthForm } from '@/components/auth/auth-form';

export const metadata: Metadata = {
  title: 'Create account',
  description: 'Create a free ReadLoop account and start remembering more of what you read.',
};

export default function SignupPage() {
  return <AuthForm mode="signup" />;
}

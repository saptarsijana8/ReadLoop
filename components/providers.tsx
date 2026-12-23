'use client';

import * as React from 'react';
import { MotionConfig } from 'framer-motion';
import { Toaster } from 'sonner';

/** Client-side providers: reduced-motion aware animations + toast notifications. */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      {children}
      <Toaster
        position="top-center"
        theme="dark"
        closeButton
        toastOptions={{
          classNames: {
            toast:
              'group !rounded-xl !border !border-border !bg-surface-elevated !text-foreground !shadow-2xl',
            title: '!text-sm !font-medium !text-foreground',
            description: '!text-sm !text-muted-foreground',
            actionButton: '!bg-primary !text-primary-foreground !rounded-md',
            cancelButton: '!border !border-border !bg-surface !text-foreground !rounded-md',
            closeButton:
              '!border-border !bg-surface-elevated !text-muted-foreground hover:!text-foreground',
          },
        }}
      />
    </MotionConfig>
  );
}

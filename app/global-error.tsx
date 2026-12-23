'use client';

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body
        style={{
          backgroundColor: '#0B0B0C',
          color: '#ECECEC',
          fontFamily: 'system-ui, sans-serif',
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
        }}
      >
        <div
          style={{
            maxWidth: '420px',
            textAlign: 'center',
            border: '1px solid rgba(255,255,255,0.08)',
            background: '#141416',
            borderRadius: '12px',
            padding: '32px',
          }}
        >
          <h1 style={{ fontSize: '20px', fontWeight: 600, margin: 0 }}>ReadLoop hit an error</h1>
          <p style={{ color: '#9A9AA2', fontSize: '14px', lineHeight: 1.6 }}>
            Something went wrong while loading the app. Please try again.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              marginTop: '12px',
              backgroundColor: '#20B8CD',
              color: '#04171B',
              border: 'none',
              borderRadius: '8px',
              padding: '10px 18px',
              fontSize: '14px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}

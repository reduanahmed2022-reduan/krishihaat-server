import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { jwt } from 'better-auth/plugins';
import mongoose from 'mongoose';

import { env } from './env';

const ALLOWED_SIGNUP_ROLES = new Set(['user', 'operator']);

function normalizeSignupRole(value: unknown): 'user' | 'operator' {
  return typeof value === 'string' && ALLOWED_SIGNUP_ROLES.has(value)
    ? (value as 'user' | 'operator')
    : 'user';
}

function normalizeOptionalString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function buildAuth() {
  const client = mongoose.connection.getClient();
  const db = client.db();

  return betterAuth({
    appName: 'KrishiHaat',
    baseURL: env.BETTER_AUTH_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: env.CLIENT_URL.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    database: mongodbAdapter(db, { client }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
    },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
      },
    },
    user: {
      additionalFields: {
        role: {
          type: 'string',
          required: false,
          defaultValue: 'user',
          input: true,
        },
        phone: {
          type: 'string',
          required: false,
          defaultValue: '',
          input: true,
        },
        district: {
          type: 'string',
          required: false,
          defaultValue: '',
          input: true,
        },
        address: {
          type: 'string',
          required: false,
          defaultValue: '',
          input: true,
        },
        farmName: {
          type: 'string',
          required: false,
          defaultValue: '',
          input: true,
        },
        isVerified: {
          type: 'boolean',
          required: false,
          defaultValue: false,
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: (user) => {
            const role = normalizeSignupRole((user as Record<string, unknown>).role);
            const farmName = role === 'operator' ? normalizeOptionalString((user as Record<string, unknown>).farmName) : '';

            return Promise.resolve({
              data: {
                ...user,
                role,
                phone: normalizeOptionalString((user as Record<string, unknown>).phone),
                district: normalizeOptionalString((user as Record<string, unknown>).district),
                address: normalizeOptionalString((user as Record<string, unknown>).address),
                farmName,
                isVerified: false,
              },
            });
          },
        },
        update: {
          before: (user) => {
            const next = { ...(user as Record<string, unknown>) };
            delete next.role;
            delete next.isVerified;
            delete next.email;
            return Promise.resolve({ data: next });
          },
        },
      },
    },
    plugins: [jwt()],
  });
}

export type Auth = ReturnType<typeof buildAuth>;

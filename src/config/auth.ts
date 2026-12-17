import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { createAuthMiddleware } from 'better-auth/api';
import { jwt } from 'better-auth/plugins';
import mongoose from 'mongoose';

import { DISTRICTS } from '../utils/districts';
import { env } from './env';

const ALLOWED_SIGNUP_ROLES = new Set(['user', 'operator']);
const ALLOWED_DISTRICTS = new Set<string>(DISTRICTS);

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
          before: (user, context) => {
            const role = normalizeSignupRole((user as Record<string, unknown>).role);
            const phone = normalizeOptionalString((user as Record<string, unknown>).phone);
            const district = normalizeOptionalString((user as Record<string, unknown>).district);
            const address = normalizeOptionalString((user as Record<string, unknown>).address);
            const farmName = role === 'operator' ? normalizeOptionalString((user as Record<string, unknown>).farmName) : '';

            const isEmailSignup = context?.path === '/sign-up/email';
            if (isEmailSignup) {
              if (!phone) {
                throw new Error('Phone number is required.');
              }
              if (!district || !ALLOWED_DISTRICTS.has(district)) {
                throw new Error('A valid district is required.');
              }
              if (role === 'operator' && !farmName) {
                throw new Error('Farm name is required for operator registration.');
              }
            }

            return Promise.resolve({
              data: {
                ...user,
                role,
                phone,
                district,
                address,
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
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/sign-up/email') return undefined;

        const password = (ctx.body as Record<string, unknown> | undefined)?.password;
        if (typeof password !== 'string') return undefined;

        if (!/[A-Z]/.test(password) || !/[a-z]/.test(password)) {
          return ctx.json(
            {
              success: false,
              message: 'Password must contain at least one uppercase letter and one lowercase letter.',
            },
            { status: 400 },
          );
        }

        return undefined;
      }),
    },
  });
}

export type Auth = ReturnType<typeof buildAuth>;

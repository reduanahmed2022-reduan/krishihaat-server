import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { createAuthMiddleware } from 'better-auth/api';
import { jwt } from 'better-auth/plugins';
import mongoose from 'mongoose';

import { env } from './env';
import { DISTRICTS } from '../utils/districts';
import {
  parseTrustedOrigins,
  resolveAuthCookiePolicy,
  resolveGoogleProvider,
} from './authPolicy';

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

  const cookiePolicy = resolveAuthCookiePolicy({
    clientUrl: env.CLIENT_URL,
    backendUrl: env.BETTER_AUTH_URL,
    nodeEnv: env.NODE_ENV,
  });
  const googleProvider = resolveGoogleProvider(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);

  return betterAuth({
    appName: 'KrishiHaat',
    baseURL: env.BETTER_AUTH_URL,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: parseTrustedOrigins(env.CLIENT_URL),
    advanced: {
      // Cross-site HTTPS deployments (different registrable domains) need
      // SameSite=None + Secure; same-site deployments keep Lax. No cookie domain
      // is configured because the browser calls the API origin directly.
      useSecureCookies: cookiePolicy.secure,
      defaultCookieAttributes: {
        sameSite: cookiePolicy.sameSite,
        secure: cookiePolicy.secure,
        httpOnly: cookiePolicy.httpOnly,
      },
    },
    // MongoDB transactions require a replica set. When the client is passed,
    // better-auth 1.7.30 enables transactions by default, which makes user
    // creation and session writes throw on a standalone MongoDB instance and
    // surface as FAILED_TO_CREATE_USER / FAILED_TO_GET_SESSION. Keep the client
    // but explicitly disable transactions so standalone deployments work.
    database: mongodbAdapter(db, { client, transaction: false }),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: 6,
    },
    socialProviders: googleProvider ? { google: googleProvider } : {},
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
              if (!district) {
                throw new Error('District is required.');
              }
              if (!DISTRICTS.includes(district as (typeof DISTRICTS)[number])) {
                throw new Error('Select a valid district.');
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

        const body = (ctx.body as Record<string, unknown> | undefined) ?? {};
        const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
        const district = typeof body.district === 'string' ? body.district.trim() : '';
        const role = normalizeSignupRole(body.role);
        const farmName = typeof body.farmName === 'string' ? body.farmName.trim() : '';
        const password = body.password;

        if (!phone) {
          return ctx.json({ success: false, message: 'Phone number is required.' }, { status: 400 });
        }
        if (!district) {
          return ctx.json({ success: false, message: 'District is required.' }, { status: 400 });
        }
        if (!DISTRICTS.includes(district as (typeof DISTRICTS)[number])) {
          return ctx.json({ success: false, message: 'Select a valid district.' }, { status: 400 });
        }
        if (role === 'operator' && !farmName) {
          return ctx.json({ success: false, message: 'Farm name is required for operator registration.' }, { status: 400 });
        }

        if (typeof password !== 'string') return undefined;
        if (password.length < 6 || !/[A-Z]/.test(password) || !/[a-z]/.test(password)) {
          return ctx.json(
            {
              success: false,
              message: 'Password must be at least 6 characters and include one uppercase and one lowercase letter.',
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

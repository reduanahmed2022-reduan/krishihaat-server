import mongoose from 'mongoose';

import { buildAuth } from '../config/auth';
import { connectDB } from '../config/db';
import { env } from '../config/env';

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

async function main(): Promise<void> {
  const adminEmail = requireEnv('SEED_ADMIN_EMAIL').toLowerCase();
  const newPassword = requireEnv('ADMIN_PASSWORD_RESET');

  if (!env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required.');
  }

  await connectDB(env.MONGODB_URI);

  try {
    const auth = buildAuth();
    const ctx = await auth.$context;

    const found = await ctx.internalAdapter.findUserByEmail(adminEmail);
    if (!found?.user) {
      throw new Error('Admin password reset aborted: no user found for SEED_ADMIN_EMAIL.');
    }

    const user = found.user as { id: string; role?: unknown; email?: unknown };
    if (user.role !== 'admin') {
      throw new Error('Admin password reset aborted: target user role is not admin.');
    }

    const accounts = await ctx.internalAdapter.findAccounts(user.id);
    const credentialAccounts = accounts.filter((account) => account.providerId === 'credential');

    if (credentialAccounts.length !== 1) {
      throw new Error(
        `Admin password reset aborted: expected exactly 1 credential account, found ${credentialAccounts.length}.`,
      );
    }

    const credentialAccount = credentialAccounts[0];
    if (credentialAccount.userId !== user.id) {
      throw new Error('Admin password reset aborted: credential account is not linked to the target admin user.');
    }

    const hashedPassword = await ctx.password.hash(newPassword);
    await ctx.internalAdapter.updatePassword(user.id, hashedPassword);

    // Revoke existing sessions for this admin only (verified Better Auth 1.7.30 internal adapter API).
    const sessions = await ctx.internalAdapter.listSessions(user.id);
    const sessionTokens = sessions
      .map((session) => session.token)
      .filter((token): token is string => typeof token === 'string' && token.length > 0);

    if (sessionTokens.length > 0) {
      await ctx.internalAdapter.deleteSessions(sessionTokens);
    }

    // eslint-disable-next-line no-console -- one-time admin recovery CLI output
    console.log(
      JSON.stringify({
        ok: true,
        action: 'admin-password-reset',
        email: adminEmail,
        userId: user.id,
        role: 'admin',
        credentialAccounts: credentialAccounts.length,
        sessionsRevoked: sessionTokens.length,
      }),
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  // eslint-disable-next-line no-console -- one-time admin recovery CLI output
  console.error('[reset-admin-password] failed:', error instanceof Error ? error.message : 'Unknown error');
  process.exit(1);
});

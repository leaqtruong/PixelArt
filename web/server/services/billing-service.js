import { getDb } from '../db/index.js';
import { config } from '../config.js';
import { AppError } from '../utils/errors.js';

const FREE_PLAN_FALLBACK = {
  code: 'free',
  name: 'Starter',
  generation_quota: 50,
  max_loras: 1,
  max_resolution: 512,
};

export async function getPlanForUser(userId) {
  const db = await getDb();
  const result = await db.query(
    `SELECT pl.code, pl.name, pl.generation_quota, pl.max_loras, pl.max_resolution
     FROM billing.subscriptions s
     JOIN billing.plans pl ON pl.id = s.plan_id
     WHERE s.user_id = $1
     ORDER BY (s.status = 'active') DESC, s.created_at DESC
     LIMIT 1`,
    [userId],
  );
  return result.rows[0] || FREE_PLAN_FALLBACK;
}

export async function assertCanGenerate(user, request) {
  if (!user || !user.id) {
    throw new AppError(401, 'Sign in or create a free account to generate. Free accounts include 50 credits.', 'auth_required');
  }
  const plan = await getPlanForUser(user.id);
  const maxResolution = Math.min(Number(plan.max_resolution) || config.limits.maxOutputPixels, config.limits.maxOutputPixels);
  const requested = Math.max(Number(request.width) || 0, Number(request.height) || 0);
  if (requested > maxResolution) {
    throw new AppError(403, `Your ${plan.name} plan supports canvas sizes up to ${maxResolution}px.`, 'plan_resolution_limit');
  }
  return plan;
}

export async function reserveCredit(userId, jobId, reason = 'Asset generation') {
  const db = await getDb();
  const result = await db.query(
    `WITH updated AS (
       UPDATE billing.credit_balances
       SET balance = balance - 1, lifetime_spent = lifetime_spent + 1, updated_at = now()
       WHERE user_id = $1 AND balance > 0
       RETURNING balance
     )
     INSERT INTO billing.credit_transactions (user_id, amount, kind, reason, reference_type, reference_id)
     SELECT $1, -1, 'generation', $3, 'generation', $2 FROM updated
     RETURNING id, (SELECT balance FROM updated) AS balance`,
    [userId, jobId, reason],
  );
  if (!result.rows.length) {
    throw new AppError(402, 'You are out of credits. Credits are tied to your account plan; check your Account page for your balance.', 'insufficient_credits');
  }
  return { balance: Number(result.rows[0].balance) };
}

export async function refundCredit(userId, jobId, reason = 'Generation failed, credit refunded') {
  const db = await getDb();
  const result = await db.query(
    `WITH refunded AS (
       UPDATE billing.credit_balances cb
       SET balance = cb.balance + 1, lifetime_spent = GREATEST(cb.lifetime_spent - 1, 0), updated_at = now()
       WHERE cb.user_id = $1
         AND EXISTS (
           SELECT 1 FROM billing.credit_transactions t
           WHERE t.user_id = $1 AND t.reference_type = 'generation' AND t.reference_id = $2 AND t.amount = -1
         )
         AND NOT EXISTS (
           SELECT 1 FROM billing.credit_transactions t
           WHERE t.user_id = $1 AND t.reference_type = 'generation' AND t.reference_id = $2 AND t.kind = 'refund'
         )
       RETURNING cb.balance
     )
     INSERT INTO billing.credit_transactions (user_id, amount, kind, reason, reference_type, reference_id)
     SELECT $1, 1, 'refund', $3, 'generation', $2 FROM refunded
     RETURNING id, (SELECT balance FROM refunded) AS balance`,
    [userId, jobId, reason],
  );
  return result.rows.length > 0;
}

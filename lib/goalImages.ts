/**
 * Goal image storage for Dompet Bareng.
 *
 * Goal pictures live in the private `goal-images` bucket at
 * `<workspace_id>/<goal_id>.<ext>` and are read through short-lived signed URLs.
 * One image per goal: re-uploading replaces the object (upsert: true) and the
 * row's `image_path` is updated by the caller.
 *
 * Signed URLs are transient: never write one to the database or AsyncStorage.
 */

import { supabase } from './supabase';
import type { ReceiptImage } from './transactionInput.cjs';

/** Signed URL lifetime. Matches the private-receipt TTL. */
export const GOAL_IMAGE_SIGNED_URL_TTL_SECONDS = 300;

export const GOAL_IMAGE_BUCKET = 'goal-images';

/** Path the bucket policy expects: `<workspace uuid>/<goal uuid>.<ext>`. */
export function buildGoalImagePath(
  workspaceId: string,
  goalId: string,
  ext: 'jpg' | 'png' | 'webp'
): string {
  return `${workspaceId}/${goalId}.${ext}`;
}

/**
 * Upload one inspected image and return the stored object path.
 * Throws on failure so the caller can keep the goal saved and offer a retry.
 */
export async function uploadGoalImage(
  image: ReceiptImage,
  workspaceId: string,
  goalId: string
): Promise<string> {
  const path = buildGoalImagePath(workspaceId, goalId, image.extension);

  const { error } = await supabase.storage
    .from(GOAL_IMAGE_BUCKET)
    .upload(path, image.bytes, { contentType: image.mimeType, upsert: true });

  if (error) {
    throw new Error(`Goal image upload failed: ${error.message}`);
  }
  return path;
}

/**
 * Resolve a renderable URL for a private goal image.
 *
 * Returns null when the goal has no image. A signing or access failure throws
 * rather than returning a silently broken image.
 */
export async function resolveGoalImageUrl(path: string | null): Promise<string | null> {
  if (!path) return null;

  const { data, error } = await supabase.storage
    .from(GOAL_IMAGE_BUCKET)
    .createSignedUrl(path, GOAL_IMAGE_SIGNED_URL_TTL_SECONDS);

  if (error || !data?.signedUrl) {
    throw new Error(`Goal image link failed: ${error?.message ?? 'no signed URL returned'}`);
  }
  return data.signedUrl;
}

/**
 * Best-effort removal of a goal image. Never throws: losing the picture must
 * not block deleting or replacing the goal row.
 */
export async function removeGoalImage(path: string | null): Promise<void> {
  if (!path) return;
  try {
    await supabase.storage.from(GOAL_IMAGE_BUCKET).remove([path]);
  } catch {
    // Storage is best-effort here; an orphaned object is preferable to a
    // failed goal delete or a stuck edit screen.
  }
}

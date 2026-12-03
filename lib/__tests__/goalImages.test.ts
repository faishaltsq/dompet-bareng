import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ws = '10000000-0000-4000-8000-000000000001';
const goalId = '30000000-0000-4000-8000-000000000003';
const path = `${ws}/${goalId}.png`;

const harness = vi.hoisted(() => ({
  from: vi.fn(),
  upload: vi.fn(),
  createSignedUrl: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('../supabase', () => ({
  supabase: {
    storage: {
      from: (bucket: string) => {
        harness.from(bucket);
        return {
          upload: harness.upload,
          createSignedUrl: harness.createSignedUrl,
          remove: harness.remove,
        };
      },
    },
  },
}));

import {
  GOAL_IMAGE_BUCKET,
  GOAL_IMAGE_SIGNED_URL_TTL_SECONDS,
  buildGoalImagePath,
  removeGoalImage,
  resolveGoalImageUrl,
  uploadGoalImage,
} from '../goalImages';
import { inspectReceiptImage } from '../transactionInput.cjs';

const PNG_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d];
const JPEG_BYTES = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9];

beforeEach(() => {
  vi.resetAllMocks();
  harness.upload.mockResolvedValue({ data: { path }, error: null });
  harness.createSignedUrl.mockResolvedValue({
    data: { signedUrl: 'https://signed.invalid/goal' },
    error: null,
  });
  harness.remove.mockResolvedValue({ data: null, error: null });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildGoalImagePath', () => {
  it('builds the workspace/goal.ext path the bucket policy expects', () => {
    expect(buildGoalImagePath('ws', 'g', 'png')).toBe('ws/g.png');
    expect(buildGoalImagePath(ws, goalId, 'webp')).toBe(`${ws}/${goalId}.webp`);
  });
});

describe('uploadGoalImage', () => {
  it('uploads the inspected bytes to the goal bucket with upsert enabled', async () => {
    const image = inspectReceiptImage(Buffer.from(PNG_BYTES).toString('base64'));

    const stored = await uploadGoalImage(image, ws, goalId);

    expect(stored).toBe(path);
    expect(harness.from).toHaveBeenCalledWith('goal-images');
    expect(GOAL_IMAGE_BUCKET).toBe('goal-images');
    expect(harness.upload).toHaveBeenCalledTimes(1);
    const [uploadedPath, bytes, options] = harness.upload.mock.calls[0];
    expect(uploadedPath).toBe(path);
    expect(Array.from(bytes)).toEqual(PNG_BYTES);
    expect(options).toEqual({ contentType: 'image/png', upsert: true });
  });

  it('uses the extension that matches the actual bytes, not the source metadata', async () => {
    const image = inspectReceiptImage(`data:image/jpeg;base64,${Buffer.from(PNG_BYTES).toString('base64')}`);

    await uploadGoalImage(image, ws, goalId);

    expect(harness.upload.mock.calls[0][0]).toBe(`${ws}/${goalId}.png`);
    expect(harness.upload.mock.calls[0][2].contentType).toBe('image/png');
  });

  it('throws instead of reporting success when the upload fails', async () => {
    harness.upload.mockResolvedValue({ data: null, error: { message: 'policy violation' } });
    const image = inspectReceiptImage(Buffer.from(JPEG_BYTES).toString('base64'));

    await expect(uploadGoalImage(image, ws, goalId)).rejects.toThrow(/policy violation/);
  });
});

describe('resolveGoalImageUrl', () => {
  it('returns null when the goal has no image', async () => {
    expect(await resolveGoalImageUrl(null)).toBeNull();
    expect(harness.createSignedUrl).not.toHaveBeenCalled();
  });

  it('signs a private path with a five minute expiry', async () => {
    const url = await resolveGoalImageUrl(path);

    expect(GOAL_IMAGE_SIGNED_URL_TTL_SECONDS).toBe(300);
    expect(harness.createSignedUrl).toHaveBeenCalledWith(path, GOAL_IMAGE_SIGNED_URL_TTL_SECONDS);
    expect(url).toBe('https://signed.invalid/goal');
    expect(url).not.toContain('public');
  });

  it('throws on a signing denial rather than hiding it', async () => {
    harness.createSignedUrl.mockResolvedValue({ data: null, error: { message: 'not authorized' } });

    await expect(resolveGoalImageUrl(path)).rejects.toThrow(/not authorized/);
  });

  it('throws when the client returns no signed URL', async () => {
    harness.createSignedUrl.mockResolvedValue({ data: {}, error: null });

    await expect(resolveGoalImageUrl(path)).rejects.toThrow(/no signed URL/i);
  });
});

describe('removeGoalImage', () => {
  it('does nothing for a goal without an image', async () => {
    await removeGoalImage(null);
    expect(harness.remove).not.toHaveBeenCalled();
  });

  it('removes the stored object', async () => {
    await removeGoalImage(path);
    expect(harness.remove).toHaveBeenCalledWith([path]);
  });

  it('stays silent when storage refuses the deletion', async () => {
    harness.remove.mockResolvedValue({ data: null, error: { message: 'still referenced' } });

    await expect(removeGoalImage(path)).resolves.toBeUndefined();
  });
});

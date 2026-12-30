import { MENU_PHOTO_MAX_BYTES, MENU_VIDEO_MAX_BYTES, MenuPhotoBody } from '@pos/events';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { t } from '../../../i18n';
import { button, click, fail, fakeApi, flush, mount, ok, type Call, type Mounted } from '../test-api';
import { base64Of, fitted, smallEnough } from './photo';
import { PhotoField } from './PhotoField';
import { VideoField } from './VideoField';

// 02q §5.4 (B-17): the owner's photo of a dish.
describe('making it small', () => {
  it('the longer side at most 1280, never made bigger', () => {
    expect(fitted(4000, 3000)).toEqual({ width: 1280, height: 960 });
    expect(fitted(3000, 4000)).toEqual({ width: 960, height: 1280 });
    expect(fitted(600, 400)).toEqual({ width: 600, height: 400 });
  });
  it('the best that fits the limit; none that fits: nothing', async () => {
    const tried: number[] = [];
    const draw = (bytes: (w: number, q: number) => number) => async (o: { width: number; quality: number }) => {
      tried.push(o.width);
      return new Blob([new Uint8Array(bytes(o.width, o.quality))]);
    };
    expect((await smallEnough(4000, 3000, draw((w) => (w > 1024 ? MENU_PHOTO_MAX_BYTES + 1 : 1000))))!.size).toBe(1000);
    expect(tried).toEqual([1280, 1280, 1024]);
    expect(await smallEnough(4000, 3000, draw(() => MENU_PHOTO_MAX_BYTES + 1))).toBeNull();
  });
  it('base64 of any bytes', async () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 256);
    expect(Buffer.from(await base64Of(new Blob([bytes])), 'base64').equals(Buffer.from(bytes))).toBe(true);
  });
});

describe('the field', () => {
  let m: Mounted;
  beforeEach(() => {
    sessionStorage.setItem('owner_access_token', 'A1');
    m = mount();
  });
  afterEach(() => {
    m.unmount();
    sessionStorage.clear();
  });
  const small = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });
  async function render(o: { targetId?: string | null; readOnly?: boolean; shrunk?: Blob | null; answer?: (c: Call) => Response } = {}) {
    const { api, calls } = fakeApi((c) => (c.method === 'GET' ? fail(404, 'MENU_ITEM_NOT_FOUND') : (o.answer?.(c) ?? ok({ photo: c.method === 'PUT' ? { sha256: 'a' } : null }))));
    await m.render(<PhotoField api={api} targetId={o.targetId === undefined ? 'I1' : o.targetId} readOnly={o.readOnly ?? false} shrink={async () => (o.shrunk === undefined ? small : o.shrunk)} />);
    await flush();
    return calls;
  }
  const choose = async () => {
    const input = m.container.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'karahi.heic')], configurable: true });
    await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
    await flush();
    await flush();
  };

  it('sent as soon as it is chosen, small; taken away again', async () => {
    const calls = await render();
    expect(m.container.textContent).toContain(t('photo.none'));
    await choose();
    const put = calls.find((c) => c.method === 'PUT')!;
    expect([put.url.endsWith('/v1/admin/menu-photos/I1'), MenuPhotoBody.parse(put.body)]).toEqual([true, { content_type: 'image/webp', data_base64: 'AQID' }]);
    expect(m.container.querySelector('canvas')).not.toBeNull();
    await click(button(m.container, t('photo.remove')));
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
    expect(m.container.querySelector('canvas')).toBeNull();
  });
  it('not a photo, or the cloud says no: said, and the old one stays', async () => {
    const calls = await render({ shrunk: null });
    await choose();
    expect(m.container.querySelector('[role="alert"]')!.textContent).toBe(t('photo.not_a_photo'));
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });
  it('from line B (P7-3): the reason is seen: the kit shows a field’s error only inside `pos-field--error`; gone with the next photo', async () => {
    let good = false;
    await render({ answer: () => (good ? ok({ photo: { sha256: 'a' } }) : fail(413, 'PAYLOAD_TOO_LARGE')) });
    const field = () => m.container.querySelector('[data-photo]')!.className;
    expect(field()).toBe('pos-field');
    await choose();
    expect(field()).toBe('pos-field pos-field--error');
    good = true;
    await choose();
    expect(field()).toBe('pos-field');
  });
  it('QA P6-8: the button is one of the app, with its words; the browser’s own is not seen, and opens with it', async () => {
    await render();
    const input = m.container.querySelector<HTMLInputElement>('input[type="file"]')!;
    let opened = 0;
    input.addEventListener('click', () => void (opened += 1));
    expect(input.hidden).toBe(true);
    await click(button(m.container, t('photo.add')));
    expect(opened).toBe(1);
    await choose();
    expect(button(m.container, t('photo.replace')).className).toContain('pos-btn');
  });
  it('a dish that is not saved yet, a page to read only: nothing to press', async () => {
    await render({ targetId: null });
    expect(m.container.textContent).toContain(t('photo.after_save'));
    m.unmount();
    m = mount();
    await render({ readOnly: true });
    expect(m.container.querySelector('input')).toBeNull();
  });
});

describe('02q B-32: the video', () => {
  let m: Mounted;
  beforeEach(() => {
    sessionStorage.setItem('owner_access_token', 'A1');
    m = mount();
  });
  afterEach(() => {
    m.unmount();
    sessionStorage.clear();
  });
  const render = async (answer: (c: Call) => Response) => {
    const { api, calls } = fakeApi((c) => (c.method === 'GET' ? ok({ video: null }) : answer(c)));
    await m.render(<VideoField api={api} targetId="I1" readOnly={false} />);
    await flush();
    return calls;
  };
  const choose = async (size = 3) => {
    const input = m.container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['mp4'], 'karahi.mov', { type: 'video/quicktime' });
    Object.defineProperty(file, 'size', { value: size });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
    await flush();
  };
  const alert = () => m.container.querySelector('[role="alert"]')?.textContent;

  it('sent as the file it is; how long and how big it is stands there; taken away again', async () => {
    const calls = await render((c) => ok({ video: c.method === 'PUT' ? { sha256: 'a', bytes: 3 * 1024 * 1024, seconds: 9 } : null }));
    expect(m.container.textContent).toContain(t('video.none'));
    await choose();
    const put = calls.find((c) => c.method === 'PUT')!;
    expect([put.url.endsWith('/v1/admin/menu-videos/I1'), (put.body as Blob).type]).toEqual([true, 'video/mp4']);
    expect(m.container.textContent).toContain('9 seconds, 3.0 MB');
    expect(m.container.textContent).toContain(t('video.help_big'));
    await click(button(m.container, t('video.remove')));
    expect(m.container.textContent).toContain(t('video.none'));
  });
  it('QA P7-3: the reason is seen: the kit shows a field’s error only inside `pos-field--error`; gone with the next file', async () => {
    let good = false;
    await render(() => (good ? ok({ video: { sha256: 'a', bytes: 1024, seconds: 5 } }) : fail(400, 'VALIDATION_FAILED', { field: 'video', reason: 'codec' })));
    const field = () => m.container.querySelector('[data-video]')!.className;
    expect(field()).toBe('pos-field');
    await choose(8);
    expect(field()).toBe('pos-field pos-field--error');
    good = true;
    await choose(8);
    expect(field()).toBe('pos-field');
  });
  it.each([['codec', 'video.err.codec'], ['too_long', 'video.err.too_long'], ['not_mp4', 'video.err.not_mp4']] as const)('%s: said with what to do', async (reason, key) => {
    await render(() => fail(400, 'VALIDATION_FAILED', { field: 'video', reason }));
    await choose();
    expect(alert()).toBe(t(key));
  });
  it('too big is not sent; no room left is said', async () => {
    const calls = await render(() => fail(413, 'PAYLOAD_TOO_LARGE', { limit_bytes: 300 * 1024 * 1024 }));
    await choose(MENU_VIDEO_MAX_BYTES + 1);
    expect([alert(), calls.some((c) => c.method === 'PUT')]).toEqual([t('video.err.too_big'), false]);
    await choose();
    expect(alert()).toBe(t('video.err.full'));
  });
});

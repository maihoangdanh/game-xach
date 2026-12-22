import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdir } from 'node:fs/promises';

async function register(page: Page, username: string, displayName: string) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Tạo tài khoản', exact: true }).click();
  await page.getByLabel('Tên trên bàn').fill(displayName);
  await page.getByLabel('Tên đăng nhập', { exact: true }).fill(username);
  await page.getByLabel('Mật khẩu', { exact: true }).fill('browser-test-password');
  await page.getByRole('button', { name: 'Tạo tài khoản & vào bàn' }).click();
  await expect(page.getByRole('heading', { name: 'Bàn mình.' })).toBeVisible();
  await expect(page.locator('.connection')).toHaveText('Đã kết nối');
}
test('preview: desktop/mobile layout, rules dialog, keyboard close and no horizontal overflow', async ({ page }) => {
  const failures: string[] = [];
  page.on('pageerror', error => failures.push(error.message));
  await mkdir('docs/screenshots', { recursive: true });
  await page.goto('/?demo=1');
  await expect(page.getByText('Bàn minh hoạ', { exact: true })).toBeVisible();
  await expect(page.locator('.seat')).toHaveCount(8);
  await expect(page.getByRole('img', { name: 'A bích' })).toBeVisible();
  await expect(page.getByText('18 điểm', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'docs/screenshots/table-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Luật chơi', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'docs/screenshots/table-mobile.png', fullPage: true });
  await page.getByRole('button', { name: 'Bốc thêm' }).click();
  await expect(page.getByRole('alert')).toContainText('bàn minh hoạ');
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/?demo=1&full=1');
  await expect(page.locator('.seat.occupied')).toHaveCount(8);
  await expect(page.locator('.your-cards .card')).toHaveCount(5);
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(failures).toEqual([]);
});

test('real browsers: registration, seats, dealer transfer, ready, round, reconnect, settlement and history', async ({ browser }) => {
  const a = await browser.newContext(), b = await browser.newContext(), outsider = await browser.newContext();
  const dealer = await a.newPage(), player = await b.newPage(), waiting = await outsider.newPage();
  try {
    await register(dealer, 'browser_dealer', 'Minh Anh');
    await register(player, 'browser_player', 'Tuấn');
    await dealer.getByRole('button', { name: 'Ngồi ghế 1', exact: true }).click();
    await expect(dealer.getByRole('button', { name: 'Tôi làm cái' })).toBeVisible();
    await dealer.getByRole('button', { name: 'Tôi làm cái' }).click();
    await player.getByRole('button', { name: 'Ngồi ghế 2', exact: true }).click();
    await player.getByRole('button', { name: 'Xin làm cái ván sau' }).click();
    await dealer.getByRole('button', { name: 'Đồng ý', exact: true }).click();
    await player.getByRole('button', { name: 'Nhận cái', exact: true }).click();
    // Player now deals; original dealer becomes the 16-point player.
    await expect(player.getByRole('button', { name: 'Chia bài', exact: true })).toBeDisabled();
    await dealer.getByRole('button', { name: '5', exact: true }).click();
    await expect(dealer.getByRole('button', { name: '5', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await dealer.getByRole('button', { name: 'Tôi sẵn sàng' }).click();
    await player.getByRole('button', { name: 'Chia bài', exact: true }).click();
    await expect(dealer.getByText('16 điểm', { exact: true })).toBeVisible();
    await expect(player.getByRole('button', { name: 'Bốc thêm' })).toBeDisabled();
    await expect(player.locator('.seat-cards .card:not(.back)')).toHaveCount(0);
    await register(waiting, 'browser_waiting', 'Linh');
    await expect(waiting.getByRole('button', { name: 'Ngồi ghế 3', exact: true })).toBeDisabled();
    await expect(waiting.getByRole('img')).toHaveCount(0);
    await b.setOffline(true);
    await expect(player.locator('.connection')).toContainText('Đang kết nối lại');
    await expect(player.getByRole('button', { name: 'Bốc thêm' })).toBeDisabled();
    await b.setOffline(false);
    await expect(player.locator('.connection')).toHaveText('Đã kết nối');
    await expect(player.getByText('17 điểm', { exact: true })).toBeVisible();
    const latest = await (await dealer.request.get('/api/table')).json() as { tableVersion: string };
    await expect(dealer.locator('.game-main')).toHaveAttribute('data-table-version', latest.tableVersion);
    await dealer.getByRole('button', { name: 'Dằn bài' }).click();
    await expect(player.getByRole('button', { name: 'Dằn bài' })).toBeEnabled();
    await player.getByRole('button', { name: 'Dằn bài' }).click();
    await expect(dealer.locator('.balance-value')).toHaveText('-5xu');
    await expect(player.locator('.balance-value')).toHaveText('+5xu');
    await expect(waiting.getByRole('button', { name: 'Ngồi ghế 3', exact: true })).toBeEnabled();
    await dealer.getByRole('button', { name: 'Lịch sử', exact: true }).click();
    await dealer.locator('.history-row').first().click();
    await dealer.getByRole('button', { name: 'Xem bài cái lúc xét', exact: true }).click();
    await expect(dealer.getByText('17 điểm', { exact: false })).toBeVisible();
    await dealer.keyboard.press('Escape');
    await expect(dealer.getByRole('button', { name: 'Chốt ngày', exact: true })).toHaveCount(0);
    await waiting.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await waiting.getByLabel('Tên đăng nhập', { exact: true }).fill('browser_admin');
    await waiting.getByLabel('Mật khẩu', { exact: true }).fill('browser-test-password');
    await waiting.getByRole('button', { name: 'Vào bàn thôi' }).click();
    await expect(waiting.locator('.connection')).toHaveText('Đã kết nối');
    await waiting.getByRole('button', { name: 'Chốt ngày', exact: true }).click();
    await waiting.getByRole('button', { name: 'Xem trước khi chốt' }).click();
    await expect(waiting.getByRole('dialog').getByText('Minh Anh trả Tuấn')).toContainText('5 xu');
    await expect(dealer.locator('.balance-value')).toHaveText('-5xu');
    await waiting.getByRole('button', { name: 'Xác nhận chốt và reset xu' }).click();
    await expect(waiting.getByRole('dialog').getByRole('status')).toContainText('Đã chốt kỳ');
    await expect(dealer.locator('.balance-value')).toHaveText('0xu');
    await expect(player.locator('.balance-value')).toHaveText('0xu');
    await dealer.getByRole('button', { name: 'Khoản trả / nhận' }).click();
    await expect(dealer.getByRole('dialog').getByText('Trả cho Tuấn')).toContainText('5 xu');
    await dealer.keyboard.press('Escape');
    await dealer.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await expect(dealer.getByRole('heading', { name: 'Ghế đang chờ bạn.' })).toBeVisible();
  } finally { await a.close(); await b.close(); await outsider.close(); }
});

test('login layout and invalid credentials error are accessible', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Tên đăng nhập', { exact: true }).fill('missing_account');
  await page.getByLabel('Mật khẩu', { exact: true }).fill('wrong-password');
  await page.getByRole('button', { name: 'Vào bàn thôi' }).click();
  await expect(page.getByRole('alert')).toContainText('chưa đúng');
  await page.screenshot({ path: 'docs/screenshots/login-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 360, height: 800 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

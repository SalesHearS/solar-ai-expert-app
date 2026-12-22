import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../src/ui/App';
import { LocalStore } from '../../src/data/store';

function renderApp() {
  localStorage.setItem('sae.locale', 'en');
  const store = new LocalStore('it', null);
  const user = userEvent.setup();
  render(<App store={store} clock={() => new Date().toISOString()} />);
  return { store, user };
}

async function signInAs(user: ReturnType<typeof userEvent.setup>, label: RegExp) {
  await user.click(await screen.findByRole('button', { name: label }));
}

async function navTo(user: ReturnType<typeof userEvent.setup>, name: string): Promise<HTMLElement> {
  const nav = await screen.findByRole('navigation', { name: 'Main' });
  const l = within(nav).queryByRole('link', { name });
  if (l) return l;
  await user.click(within(nav).getByRole('button', { name: 'More' }));
  return within(nav).getByRole('link', { name });
}

async function createLead(user: ReturnType<typeof userEvent.setup>, name: string, phone: string, consent = true) {
  await user.click(await navTo(user, 'Leads'));
  await user.click(await screen.findByRole('link', { name: 'New lead' }));
  await user.type(screen.getByLabelText(/Customer name/), name);
  await user.type(screen.getByLabelText(/^Phone/), phone);
  await user.type(screen.getByLabelText(/^Address/), '12 Le Loi, District 1');
  if (consent) await user.click(screen.getByLabelText('Customer gave consent'));
  await user.click(screen.getByRole('button', { name: 'Create lead' }));
}

describe('DEMO app flows (jsdom)', () => {
  it('shows a DEMO banner and requires choosing a role', async () => {
    renderApp();
    expect(await screen.findByText(/DEMO MODE/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Demo Sales An/ })).toBeInTheDocument();
  });

  it('validates lead input and creates a lead', async () => {
    const { user } = renderApp();
    await signInAs(user, /Demo Sales An/);
    await user.click(await navTo(user, 'Leads'));
    await user.click(await screen.findByRole('link', { name: 'New lead' }));
    await user.click(screen.getByRole('button', { name: 'Create lead' }));
    expect(await screen.findByText(/Enter the customer name/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Customer name/), 'Tran Van Binh');
    await user.type(screen.getByLabelText(/^Phone/), '123');
    await user.click(screen.getByRole('button', { name: 'Create lead' }));
    expect(await screen.findByText(/Vietnamese phone number/)).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/^Phone/));
    await user.type(screen.getByLabelText(/^Phone/), '+84 901 234 567');
    await user.click(screen.getByRole('button', { name: 'Create lead' }));
    expect(await screen.findByRole('heading', { name: /Tran Van Binh/ })).toBeInTheDocument();
    expect(screen.getByText(/No consent recorded/)).toBeInTheDocument();
  });

  it('warns about duplicates and requires explicit acknowledgement (no auto-merge)', async () => {
    const { user, store } = renderApp();
    await signInAs(user, /Demo Sales An/);
    await createLead(user, 'Le Thi Cuc', '0901234567');
    await screen.findByRole('heading', { name: /Le Thi Cuc/ });
    await user.click(await navTo(user, 'Leads'));
    await createLead(user, 'Lê Thị Cúc', '+84 901 234 567');
    const alert = await screen.findByText('Possible duplicates');
    expect(within(alert.closest('div')!).getByText(/Same phone number/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create lead' })).toBeDisabled();
    await user.click(screen.getByLabelText(/I checked these/));
    await user.click(screen.getByRole('button', { name: 'Create lead' }));
    await screen.findByRole('heading', { name: /Lê Thị Cúc/ });
    expect((await store.list('tenants/demo-tenant/leads')).length).toBe(2);
  });

  it('disqualification requires a reason; sales cannot see another rep\'s lead', async () => {
    const { user } = renderApp();
    await signInAs(user, /Demo Sales An/);
    await createLead(user, 'Pham Duc', '0912345678');
    await screen.findByRole('heading', { name: /Pham Duc/ });
    await user.selectOptions(screen.getByLabelText('Status'), 'Disqualified');
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeDisabled();
    await user.type(screen.getByLabelText(/Reason/), 'Rented roof, owner refuses');
    await user.click(confirm);
    expect(await screen.findByRole('heading', { name: /Pham Duc Disqualified/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await signInAs(user, /Demo Sales Binh/);
    // direct URL to another rep's lead is refused
    expect(await screen.findByText(/not found or not accessible/)).toBeInTheDocument();
    await user.click(await navTo(user, 'Leads'));
    expect(await screen.findByText(/No leads yet/)).toBeInTheDocument();
  });

  it('survey → three options → immutable quote, end to end', async () => {
    const { user } = renderApp();
    await signInAs(user, /Demo Sales An/);
    await createLead(user, 'Hoang Minh', '0987654321', false);
    await screen.findByRole('heading', { name: /Hoang Minh/ });
    await user.click(screen.getByRole('link', { name: 'Open survey wizard' }));
    await user.click(await screen.findByRole('button', { name: /2\. Site & GPS/ }));
    await user.type(screen.getByLabelText(/Google Maps link/), 'https://www.google.com/maps/place/x/@10.7769,106.7009,17z');
    await user.click(screen.getByRole('button', { name: 'Read coordinates from link' }));
    expect(screen.getByLabelText(/Latitude/)).toHaveValue(10.7769);
    await user.click(screen.getByRole('button', { name: /3\. Roof planes/ }));
    await user.click(screen.getByRole('button', { name: 'Add roof plane' }));
    expect(await screen.findByText(/Fits \d+ × DEMO-PV-550/)).toBeInTheDocument();
    const tilt = screen.getByLabelText(/Tilt/);
    await user.clear(tilt); await user.type(tilt, '91');
    expect(await screen.findAllByText(/Tilt must be between 0° and 90°/)).not.toHaveLength(0);
    await user.clear(tilt); await user.type(tilt, '12');
    await user.click(screen.getByRole('button', { name: 'Use DEMO synthetic yield' }));
    await user.click(screen.getByRole('button', { name: /4\. Bills & load/ }));
    await user.selectOptions(screen.getByLabelText('Tariff'), 'DEMO-RES-TIERED');
    await user.click(screen.getByRole('button', { name: 'Add bill' }));
    await user.type(screen.getByLabelText('Period start'), '2026-11-01');
    await user.type(screen.getByLabelText('Period end'), '2026-11-30');
    await user.type(screen.getByLabelText('kWh'), '650');
    await user.type(screen.getByLabelText('Amount (VND)'), '2000000');
    await user.click(screen.getByRole('button', { name: /6\. Options/ }));
    await user.click(screen.getByRole('button', { name: 'Calculate options' }));
    for (const tier of ['economy', 'balanced', 'premium']) expect(await screen.findByRole('article', { name: tier })).toBeInTheDocument();
    expect(screen.getAllByText('UNVERIFIED').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: /7\. Quote & follow-up/ }));
    await user.click(screen.getByRole('button', { name: /Issue quote/ }));
    expect(await screen.findByText(/consent has not been recorded/)).toBeInTheDocument();
  }, 30_000);

  it('issues a quote once consent exists, and verifies its hash', async () => {
    const { user } = renderApp();
    await signInAs(user, /Demo Sales An/);
    await createLead(user, 'Vo Thanh', '0977000111', true);
    await screen.findByRole('heading', { name: /Vo Thanh/ });
    await user.click(screen.getByRole('link', { name: 'Open survey wizard' }));
    await user.click(await screen.findByRole('button', { name: /2\. Site & GPS/ }));
    await user.type(screen.getByLabelText(/Latitude/), '10.8');
    await user.type(screen.getByLabelText(/Longitude/), '106.7');
    await user.click(screen.getByRole('button', { name: /3\. Roof planes/ }));
    await user.click(screen.getByRole('button', { name: 'Add roof plane' }));
    await user.click(screen.getByRole('button', { name: 'Use DEMO synthetic yield' }));
    await user.click(screen.getByRole('button', { name: /4\. Bills & load/ }));
    await user.selectOptions(screen.getByLabelText('Tariff'), 'DEMO-RES-TIERED');
    await user.click(screen.getByRole('button', { name: 'Add bill' }));
    await user.type(screen.getByLabelText('Period start'), '2026-11-01');
    await user.type(screen.getByLabelText('Period end'), '2026-11-30');
    await user.type(screen.getByLabelText('kWh'), '650');
    await user.type(screen.getByLabelText('Amount (VND)'), '2000000');
    await user.click(screen.getByRole('button', { name: /7\. Quote & follow-up/ }));
    await user.click(screen.getByRole('button', { name: /Issue quote/ }));
    expect(await screen.findByText(/Issued SAE-\d{8}-[0-9A-F]{8}-V1/)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Verify integrity' }));
    expect(await screen.findByText(/Hash verified/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Layout (DXF)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'In 3 days' }));
    await waitFor(() => expect(screen.getAllByText(/Due \d{4}-\d{2}-\d{2}/).length).toBeGreaterThan(0));
  }, 30_000);

  it('manager: sample pipeline → KPI dashboard, per-rep table, kanban with search, simulated channel outbox', async () => {
    const { user } = renderApp();
    await signInAs(user, /Demo Manager/);
    await user.click(await screen.findByRole('link', { name: 'Dashboard' }));
    await user.click(await screen.findByRole('button', { name: 'Load sample pipeline' }));
    expect(await screen.findByText('1 won · 1 lost', {}, { timeout: 15000 })).toBeInTheDocument();
    expect(screen.getByText('By sales rep')).toBeInTheDocument();
    await user.click(await navTo(user, 'Pipeline'));
    const won = await screen.findByRole('region', { name: 'Won' });
    expect(within(won).getByText(/Phạm Thu Trang/)).toBeInTheDocument();
    await user.type(screen.getByLabelText(/^Search/), 'khoa');
    await waitFor(() => expect(screen.queryByText(/Nguyễn Thị Hoa/)).not.toBeInTheDocument());
    expect(screen.getByText(/Trần Minh Khoa/)).toBeInTheDocument();
    await user.click(await navTo(user, 'Audit log'));
    expect(await screen.findByText('Channel outbox (Telegram / Zalo)')).toBeInTheDocument();
    expect((await screen.findAllByText(/SIMULATED-telegram-project-chat/)).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Deliver pending now' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Sent \d+/);
  }, 30000);

  it('internal collaboration: assign a task, comment with @mention, hand over, inbox shows it', async () => {
    const { user } = renderApp();
    await signInAs(user, /Demo Manager/);
    await user.click(await navTo(user, 'Tasks'));
    const form = (await screen.findByRole('heading', { name: 'New task' })).closest('form')!;
    await user.type(within(form).getByLabelText(/^Title/), 'Check inverter room');
    await user.selectOptions(within(form).getByLabelText('Assignee'), 'demo-sales-1');
    await user.type(within(form).getByLabelText(/^Due date/), '2026-12-30');
    await user.click(within(form).getByRole('button', { name: 'New task' }));
    expect(await screen.findByText('Check inverter room')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await signInAs(user, /Demo Sales An/);
    await user.click(await navTo(user, 'Inbox'));
    expect(await screen.findByText(/Task assigned to you: “Check inverter room”/)).toBeInTheDocument();
    await user.click(await navTo(user, 'Tasks'));
    await user.click(await screen.findByText(/Comments and hand-over/));
    await user.type(screen.getByLabelText(/^Comment/), 'Need access key, @Demo Manager');
    await user.click(screen.getByRole('button', { name: 'Post' }));
    expect(await screen.findByText('Need access key, @Demo Manager')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Hand over to'), 'demo-engineer');
    await user.type(screen.getByLabelText('Hand-over note'), 'Engineer must check wiring');
    await user.click(screen.getByRole('button', { name: 'Hand over' }));
    await waitFor(() => expect(screen.queryByText('Check inverter room')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await signInAs(user, /Demo Manager/);
    await user.click(await navTo(user, 'Inbox'));
    expect(await screen.findByText(/You were mentioned on task “Check inverter room”/)).toBeInTheDocument();
    expect(screen.getByText(/Task handed over: “Check inverter room”/)).toBeInTheDocument();
  }, 30000);

  it('dispute: a party raises it on a lead, manager assigns an independent reviewer, reviewer decides, evidence verifies', async () => {
    const { user } = renderApp();
    await signInAs(user, /Demo Sales An/);
    await createLead(user, 'Vu Thi Lan', '0976543210');
    await screen.findByRole('heading', { name: /Vu Thi Lan/ });
    await user.click(screen.getByText('Raise a dispute'));
    await user.type(screen.getByLabelText(/^What is disputed/), 'Lead source was credited to the wrong rep');
    await user.click(screen.getByRole('button', { name: 'Raise dispute' }));
    expect(await screen.findByText(/This lead is frozen by an open dispute case/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await signInAs(user, /Demo Manager/);
    await user.click((await screen.findAllByRole('link', { name: 'Disputes' }))[0]!);
    await user.selectOptions(await screen.findByLabelText('Assign an independent reviewer'), 'demo-engineer');
    await user.click(screen.getByRole('button', { name: 'Assign' }));
    expect(await screen.findByText('Under review')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Verify frozen evidence' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Evidence unchanged');
    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await signInAs(user, /Demo Engineer/);
    await user.click((await screen.findAllByRole('link', { name: 'Disputes' }))[0]!);
    await user.type(await screen.findByLabelText(/^Reasoning/), 'Activity log shows the first contact by this rep');
    await user.click(screen.getByRole('button', { name: 'Record decision' }));
    expect(await screen.findByText('Decided')).toBeInTheDocument();
  }, 30000);

  it('DEMO simulations: PVGIS outage keeps the survey and falls back; simulated OCR bill needs confirmation; offline draft is encrypted and syncs', async () => {
    const { user } = renderApp();
    await signInAs(user, /Demo Sales An/);
    await createLead(user, 'Ly Thanh Son', '0965432100');
    await screen.findByRole('heading', { name: /Ly Thanh Son/ });
    await user.click(screen.getByRole('link', { name: 'Open survey wizard' }));
    await user.click(await screen.findByRole('button', { name: /2\. Site & GPS/ }));
    await user.type(screen.getByLabelText(/Latitude/), '10.8');
    await user.type(screen.getByLabelText(/Longitude/), '106.7');
    await user.click(screen.getByRole('button', { name: /3\. Roof planes/ }));
    await user.click(screen.getByRole('button', { name: 'Add roof plane' }));
    await user.selectOptions(screen.getByLabelText('DEMO: simulated PVGIS behaviour'), 'timeout');
    await user.click(screen.getByRole('button', { name: 'Fetch PVGIS yield (simulated)' }));
    expect(await screen.findByText(/PVGIS timed out/)).toBeInTheDocument();
    expect(screen.getByText(/The survey is saved/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('DEMO: simulated PVGIS behaviour'), 'ok');
    await user.click(screen.getByRole('button', { name: 'Fetch PVGIS yield (simulated)' }));
    await waitFor(() => expect(screen.queryByText(/PVGIS timed out/)).not.toBeInTheDocument());
    expect((await screen.findAllByText(/simulated/i)).length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: /4\. Bills & load/ }));
    const file = new File([new Uint8Array(1234)], 'bill-nov.jpg', { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText(/Read a bill photo \(simulated OCR/), file);
    const confirm = await screen.findByRole('button', { name: 'Confirm OCR value' });
    await user.click(confirm);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Confirm OCR value' })).not.toBeInTheDocument());
    // go offline (simulated): the next save is kept encrypted on the device, then synced
    await user.click(screen.getByLabelText('DEMO: simulate being offline'));
    await user.click(screen.getByRole('button', { name: /5\. Goals/ }));
    expect(await screen.findByText(/Saved on this device only \(simulated offline\), encrypted/)).toBeInTheDocument();
    await user.click(screen.getByLabelText('DEMO: simulate being offline'));
    await user.click(screen.getByRole('button', { name: 'Sync draft now' }));
    await waitFor(() => expect(screen.queryByText(/Saved on this device only/)).not.toBeInTheDocument());
  }, 30000);
  it('document sync: sales files meeting notes to simulated Google Drive and the timeline shows it', async () => {
    const { user } = renderApp();
    await signInAs(user, /Demo Sales An/);
    await createLead(user, 'Đỗ Minh Khang', '0977000333', true);
    await screen.findByRole('heading', { name: /Đỗ Minh Khang/ });
    await user.selectOptions(screen.getByLabelText('Log activity'), 'meeting');
    await user.type(screen.getByLabelText(/^Notes/), 'Met on site, wants a quote by Friday');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await screen.findByText('Met on site, wants a quote by Friday');
    expect(screen.getByText(/Filed to: Google Drive \(simulated\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sync documents' }));
    expect(await screen.findByText(/Uploaded 1, already synced 0, failed 0, skipped 0/)).toBeInTheDocument();
    expect(await screen.findByText('Meeting and contact notes.txt', { selector: 'td' })).toBeInTheDocument();
    expect(await screen.findByText(/Filed .* to Google Drive \(simulated\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Sync documents' }));
    expect(await screen.findByText(/Uploaded 0, already synced 1/)).toBeInTheDocument();
  }, 30_000);
  it('Vietnamese by default for a new device; the switch changes the language and is remembered', async () => {
    localStorage.removeItem('sae.locale');
    const user = userEvent.setup();
    render(<App store={new LocalStore('it-vi', null)} clock={() => new Date().toISOString()} />);
    expect(await screen.findByRole('heading', { name: 'Đăng nhập' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Demo Sales An/ }));
    expect(await screen.findByRole('link', { name: 'Khách hàng' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Phễu bán hàng' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'English' }));
    expect(await screen.findByRole('link', { name: 'Leads' })).toBeInTheDocument();
    expect(localStorage.getItem('sae.locale')).toBe('en');
  });
  it('To do today: a new customer shows up with no next step, and one tap books the call-back', async () => {
    const { user } = renderApp();
    await signInAs(user, /Demo Sales An/);
    await createLead(user, 'Tạ Văn Nhanh', '0977000444', true);
    await screen.findByRole('heading', { name: /Tạ Văn Nhanh/ });
    await user.click(await navTo(user, 'Inbox'));
    const card = (await screen.findByRole('heading', { name: /To do today/ })).closest('section')!;
    await within(card as HTMLElement).findByText('No next step booked');
    await user.click(within(card as HTMLElement).getByRole('button', { name: 'Book call-back in 3 days' }));
    expect(await within(card as HTMLElement).findByText(/Nothing waiting/)).toBeInTheDocument();
  }, 30_000);
});

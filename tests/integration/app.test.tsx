import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../src/ui/App';
import { LocalStore } from '../../src/data/store';

function renderApp() {
  const store = new LocalStore('it', null);
  const user = userEvent.setup();
  render(<App store={store} clock={() => new Date().toISOString()} />);
  return { store, user };
}

async function signInAs(user: ReturnType<typeof userEvent.setup>, label: RegExp) {
  await user.click(await screen.findByRole('button', { name: label }));
}

async function createLead(user: ReturnType<typeof userEvent.setup>, name: string, phone: string, consent = true) {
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
    await user.click(screen.getByRole('link', { name: 'Leads' }));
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
    await user.click(screen.getByRole('link', { name: 'Leads' }));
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
    await user.click(screen.getByRole('button', { name: 'In 3 days' }));
    await waitFor(() => expect(screen.getAllByText(/Due \d{4}-\d{2}-\d{2}/).length).toBeGreaterThan(0));
  }, 30_000);
});

import { tr } from "./i18n";
import { useState } from 'react';
import { ActionForm, Field, Button, Modal } from './ui';
import { request, forgetSession } from './api';
export default function AccountDeletion({
  user
}) {
  const [open, setOpen] = useState(false);
  return <section className="panel padded"><h2>{tr("Delete account")}</h2>
 <p>{tr("Your account will be deactivated immediately. You can restore it within 30 days. After that, your account, records and attachments will be permanently deleted.")}</p>
 <p className="hint">{tr("Export any reports you need before continuing. Local cleanup runs while the application is running; overdue deletion resumes when it starts again.")}</p>
 <Button onClick={() => setOpen(true)}>{tr("Request account deletion")}</Button>
 {open && <Modal title={tr("Deactivate and schedule deletion")} onClose={() => setOpen(false)}>
 <p>{tr("This signs out every session. To cancel deletion within 30 days, choose Restore a deactivated account on the sign-in page.")}</p>
 <ActionForm build={b => ({
        ...b,
        email: user.email
      })} onSubmit={b => request('/auth/delete-account', {
        method: 'POST',
        body: b
      })} onDone={() => forgetSession()} label={tr("Deactivate account")}>
 <Field name="password" label={tr("Current password")} type="password" required autoComplete="current-password" />
 <Field name="confirmation" label={tr("Type DELETE to confirm")} required pattern="DELETE" autoComplete="off" />
 </ActionForm></Modal>}
 </section>;
}

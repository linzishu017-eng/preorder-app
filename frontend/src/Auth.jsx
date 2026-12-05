import LanguagePicker from './LanguagePicker';
import { tr } from "./i18n";
import { useState } from 'react';
import { Package, ArrowRight, ShieldCheck } from 'lucide-react';
import { ActionForm, Field, currencies } from './ui';
import { signIn, request, forgetSession } from './api';
export default function Auth() {
  const [mode, setMode] = useState('login'),
    [message, setMessage] = useState('');
  const change = m => {
    setMode(m);
    setMessage('');
  };
  return <main className="auth-page"><section className="auth-story"><a className="brand" href="#"><Package size={29} /><span>{tr("Preorder")}<small>{tr("Payment Tracker")}</small></span></a><div><span className="story-line" /><h1>{tr("A little more order.")}<br />{tr("A lot more peace")}<br />{tr("of mind.")}</h1><p>{tr("From the first deposit to the final delivery.")}<br />{tr("Keep your collection and every payment together.")}</p></div><p className="private-note"><ShieldCheck size={16} />{" " + tr("Your collection. Your private workspace.")}</p></section><section className="auth-form"><div className="auth-inner"><LanguagePicker/><h2>{mode === 'register' ? tr("Make room for your collection") : mode === 'forgot-password' ? tr("Recover your account") : mode === 'reset-password' ? tr("Choose a new password") : mode === 'restore-account' ? tr("Restore your account") : tr("Welcome back")}</h2><p>{mode === 'login' ? tr("Sign in to pick up where you left off.") : mode === 'register' ? tr("Create your private tracking workspace.") : tr("Get back to your collection.")}</p>{mode === 'restore-account' && <p className="hint">{tr("Cancel deletion within 30 days using your email and current password. Restoring keeps your existing records.")}</p>}{message && <div className="notice" role="status">{tr(message)}</div>}<ActionForm key={mode} build={b => mode === 'register' ? {
          ...b,
          timeZone: b.timeZone || 'Asia/Kuala_Lumpur'
        } : b} onSubmit={b => ['login', 'register', 'restore-account'].includes(mode) ? signIn(mode, b) : request('/auth/' + mode, {
          method: 'POST',
          body: b
        })} onDone={r => {
          if (!['login', 'register', 'restore-account'].includes(mode)) {
            setMessage(mode === 'forgot-password' ? 'If the account exists, recovery instructions have been created. Local development uses a private recovery outbox; no email is sent.' : r.message);
            if (mode === 'reset-password') forgetSession();
          }
        }} label={mode === 'register' ? tr("Create account") : mode === 'login' ? tr("Sign in") : mode === 'forgot-password' ? tr("Request recovery") : mode === 'restore-account' ? tr("Restore account") : tr("Reset password")}>{mode === 'register' && <Field name="displayName" label={tr("Your name")} required maxLength={100} autoComplete="name" />}{mode !== 'reset-password' && <Field name="email" label={tr("Email address")} type="email" required autoComplete="email" />}{['login', 'register', 'restore-account'].includes(mode) && <Field name="password" label={tr("Password")} type="password" required minLength={mode === 'register' ? 12 : 1} maxLength={72} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />} {mode === 'register' && <><p className="hint">{tr("Use at least 12 characters. Your password is never shared.")}</p><div className="form-grid"><Field name="defaultCurrency" label={tr("Default currency")} options={currencies.map(c => ({
                value: c,
                label: c
              }))} defaultValue="MYR" /><Field name="timeZone" label={tr("Time zone")} defaultValue={Intl.DateTimeFormat().resolvedOptions().timeZone} required /></div></>}{mode === 'reset-password' && <><Field name="token" label={tr("Recovery token")} required autoComplete="off" /><Field name="newPassword" label={tr("New password")} type="password" required minLength={12} maxLength={72} autoComplete="new-password" /></>}</ActionForm><div className="auth-links">{mode === 'login' ? <><button onClick={() => change('forgot-password')}>{tr("Forgot password?")}</button><button onClick={() => change('restore-account')}>{tr("Restore a deactivated account")}</button><p>{tr("New here?") + " "}<button onClick={() => change('register')}>{tr("Create an account") + " "}<ArrowRight size={13} /></button></p></> : <><button onClick={() => change('login')}>{tr("Back to sign in")}</button>{mode === 'forgot-password' && <button onClick={() => change('reset-password')}>{tr("I have a recovery token")}</button>}</>}</div></div></section></main>;
}

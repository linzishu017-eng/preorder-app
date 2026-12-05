import {languages,useLanguage,useLanguageStatus,setLanguage,tr} from './i18n';
export default function LanguagePicker(){
  const language=useLanguage(),status=useLanguageStatus();
  return <div className="language-picker"><label className="field"><span>{tr('Language')}</span><select aria-label={tr('Language')} aria-busy={status.loading} value={status.loading?status.requested:language} onChange={e=>void setLanguage(e.target.value)}>{languages.map(l=><option key={l.code} value={l.code} lang={l.code} dir="auto">{l.name}</option>)}</select></label><div role="status" aria-live="polite">{status.loading&&<p className="hint">{tr('Loading language…')}</p>}{status.error&&<><p className="danger">{tr('Could not load this language. Your current language is unchanged.')}</p><button type="button" className="text-button" onClick={()=>void setLanguage(status.requested)}>{tr('Try again')}</button></>}</div></div>;
}


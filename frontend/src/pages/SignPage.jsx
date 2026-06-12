import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, formatDate } from '../api.js';
import SignaturePad from '../components/SignaturePad.jsx';
import StatusBadge from '../components/StatusBadge.jsx';

export default function SignPage() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const [mode, setMode] = useState('drawn');
  const [drawnData, setDrawnData] = useState(null);
  const [typedName, setTypedName] = useState('');
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [declined, setDeclined] = useState(false);

  useEffect(() => {
    api(`/sign/${token}`)
      .then(setData)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [token]);

  const handleSign = async (e) => {
    e.preventDefault();
    setError('');
    const signature = mode === 'drawn' ? drawnData : typedName.trim();
    if (!signature) {
      setError(mode === 'drawn' ? 'Desenhe sua assinatura antes de confirmar' : 'Digite seu nome completo');
      return;
    }
    if (!consent) {
      setError('É necessário aceitar a declaração de assinatura eletrônica');
      return;
    }
    setSubmitting(true);
    try {
      const result = await api(`/sign/${token}`, {
        method: 'POST',
        body: { type: mode, data: signature, consent: true },
      });
      setReceipt(result.receipt);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecline = async () => {
    const reason = window.prompt('Deseja informar um motivo para a recusa? (opcional)') ?? '';
    if (!window.confirm('Confirmar a recusa da assinatura deste documento?')) return;
    setError('');
    try {
      await api(`/sign/${token}/decline`, { method: 'POST', body: { reason } });
      setDeclined(true);
    } catch (err) {
      setError(err.message);
    }
  };

  if (loading) {
    return (
      <div className="center-screen">
        <div className="spinner" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="sign-shell">
        <div className="sign-card center-text">
          <img src="/logo.png" alt="Logo" className="auth-logo" />
          <h1>Link inválido</h1>
          <p>{error || 'Este link de assinatura não existe ou expirou.'}</p>
        </div>
      </div>
    );
  }

  const { document: doc, signer, otherSigners } = data;

  if (receipt) {
    return (
      <div className="sign-shell">
        <div className="sign-card center-text">
          <div className="success-icon">✓</div>
          <h1>Documento assinado!</h1>
          <p>Sua assinatura foi registrada com sucesso e vinculada ao documento.</p>
          <dl className="meta-list receipt">
            <div><dt>Documento</dt><dd>{doc.title}</dd></div>
            <div><dt>Assinado em</dt><dd>{formatDate(receipt.signedAt)}</dd></div>
            <div><dt>Código de verificação</dt><dd><code>{receipt.verificationCode}</code></dd></div>
            <div><dt>Hash do documento</dt><dd><code className="hash">{receipt.documentHash}</code></dd></div>
          </dl>
          <p className="hint">
            Guarde o código de verificação: qualquer pessoa pode confirmar a autenticidade em{' '}
            <a href={`/verify/${receipt.verificationCode}`}>nossa página de verificação</a>.
          </p>
        </div>
      </div>
    );
  }

  if (declined || signer.status === 'declined') {
    return (
      <div className="sign-shell">
        <div className="sign-card center-text">
          <img src="/logo.png" alt="Logo" className="auth-logo" />
          <h1>Assinatura recusada</h1>
          <p>Sua recusa foi registrada e o remetente foi notificado.</p>
        </div>
      </div>
    );
  }

  if (signer.status === 'signed') {
    return (
      <div className="sign-shell">
        <div className="sign-card center-text">
          <div className="success-icon">✓</div>
          <h1>Você já assinou este documento</h1>
          <p>Assinatura registrada em {formatDate(signer.signedAt)}.</p>
          <p className="hint">
            Verifique a autenticidade com o código <code>{doc.verificationCode}</code> na{' '}
            <a href={`/verify/${doc.verificationCode}`}>página de verificação</a>.
          </p>
        </div>
      </div>
    );
  }

  if (doc.status === 'cancelled') {
    return (
      <div className="sign-shell">
        <div className="sign-card center-text">
          <img src="/logo.png" alt="Logo" className="auth-logo" />
          <h1>Documento cancelado</h1>
          <p>Este documento foi cancelado pelo remetente e não pode mais ser assinado.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="sign-shell">
      <header className="sign-header">
        <img src="/logo.png" alt="Logo" className="brand-logo" />
        <span className="brand-name">Assinatura de Contratos</span>
      </header>

      <div className="sign-layout">
        <div className="sign-doc-panel card">
          <div className="sign-doc-info">
            <h1>{doc.title}</h1>
            <p className="page-subtitle">
              Enviado por <strong>{doc.ownerName}</strong> em {formatDate(doc.createdAt)}
            </p>
            {doc.description ? <p className="doc-description">{doc.description}</p> : null}
            <p className="hint">
              Documento: {doc.fileName} ·{' '}
              <a href={`/api/sign/${token}/file`} target="_blank" rel="noreferrer">abrir em nova aba</a>
            </p>
          </div>
          <iframe title="Documento PDF" src={`/api/sign/${token}/file`} className="pdf-frame" />
        </div>

        <div className="sign-action-panel">
          <div className="card">
            <h2>Assinar como</h2>
            <p className="signer-identity">
              <strong>{signer.name}</strong>
              <span className="signer-email">{signer.email}</span>
            </p>

            <div className="tabs">
              <button
                type="button"
                className={`tab ${mode === 'drawn' ? 'tab-active' : ''}`}
                onClick={() => setMode('drawn')}
              >
                Desenhar
              </button>
              <button
                type="button"
                className={`tab ${mode === 'typed' ? 'tab-active' : ''}`}
                onClick={() => setMode('typed')}
              >
                Digitar
              </button>
            </div>

            <form onSubmit={handleSign} className="form">
              {mode === 'drawn' ? (
                <SignaturePad onChange={setDrawnData} />
              ) : (
                <div>
                  <label className="field">
                    <span>Digite seu nome completo</span>
                    <input value={typedName} onChange={(e) => setTypedName(e.target.value)} placeholder={signer.name} />
                  </label>
                  {typedName.trim() ? <div className="typed-preview">{typedName}</div> : null}
                </div>
              )}

              <label className="consent">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>
                  Declaro que li o documento e concordo em assiná-lo eletronicamente. Estou ciente de que minha
                  assinatura, endereço IP, navegador e data/hora serão registrados na trilha de auditoria.
                </span>
              </label>

              {error ? <div className="alert alert-error">{error}</div> : null}

              <button className="btn btn-primary btn-block" disabled={submitting}>
                {submitting ? 'Registrando assinatura...' : 'Assinar documento'}
              </button>
              <button type="button" className="btn btn-danger-ghost btn-block" onClick={handleDecline}>
                Recusar assinatura
              </button>
            </form>
          </div>

          {otherSigners.length > 0 ? (
            <div className="card">
              <h2>Outros signatários</h2>
              <ul className="signer-list">
                {otherSigners.map((s, i) => (
                  <li key={i} className="signer-item compact">
                    <div className="signer-info">
                      <strong>{s.name}</strong>
                      <span className="signer-email">{s.email}</span>
                    </div>
                    <StatusBadge status={s.status} />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

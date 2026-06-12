import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api, formatDate } from '../api.js';
import StatusBadge from '../components/StatusBadge.jsx';

export default function VerifyPage() {
  const { code: urlCode } = useParams();
  const navigate = useNavigate();
  const [code, setCode] = useState(urlCode || '');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const check = async (value) => {
    setError('');
    setResult(null);
    setLoading(true);
    try {
      const data = await api(`/verify/${encodeURIComponent(value.trim())}`);
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (urlCode) check(urlCode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlCode]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    navigate(`/verify/${code.trim().toUpperCase()}`);
    check(code);
  };

  return (
    <div className="sign-shell">
      <header className="sign-header">
        <img src="/logo.png" alt="Logo" className="brand-logo" />
        <span className="brand-name">Verificação de autenticidade</span>
      </header>

      <div className="narrow-page">
        <div className="card">
          <h1>Verificar documento</h1>
          <p className="page-subtitle">
            Informe o código de verificação presente no recibo de assinatura para confirmar a autenticidade.
          </p>
          <form onSubmit={handleSubmit} className="verify-form">
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="Ex.: A1B2C3D4E5F6"
              maxLength={12}
            />
            <button className="btn btn-primary" disabled={loading}>
              {loading ? 'Verificando...' : 'Verificar'}
            </button>
          </form>
          {error ? <div className="alert alert-error">{error}</div> : null}
        </div>

        {result ? (
          <div className="card">
            <div className="verify-result-header">
              <h2>{result.document.title}</h2>
              <StatusBadge status={result.document.status} />
            </div>
            <dl className="meta-list">
              <div><dt>Remetente</dt><dd>{result.document.ownerName}</dd></div>
              <div><dt>Arquivo</dt><dd>{result.document.fileName}</dd></div>
              <div><dt>Criado em</dt><dd>{formatDate(result.document.createdAt)}</dd></div>
              {result.document.completedAt ? (
                <div><dt>Concluído em</dt><dd>{formatDate(result.document.completedAt)}</dd></div>
              ) : null}
              <div><dt>Hash SHA-256</dt><dd><code className="hash">{result.document.fileHash}</code></dd></div>
            </dl>

            <h3>Signatários</h3>
            <ul className="signer-list">
              {result.signers.map((s, i) => (
                <li key={i} className="signer-item compact">
                  <div className="signer-info">
                    <strong>{s.name}</strong>
                    <span className="signer-email">{s.email}</span>
                    {s.signedAt ? <span className="signer-detail">Assinado em {formatDate(s.signedAt)}</span> : null}
                  </div>
                  <StatusBadge status={s.status} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

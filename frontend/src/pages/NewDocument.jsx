import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';

export default function NewDocument() {
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [file, setFile] = useState(null);
  const [signers, setSigners] = useState([{ name: '', email: '' }]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const updateSigner = (index, field, value) => {
    setSigners((prev) => prev.map((s, i) => (i === index ? { ...s, [field]: value } : s)));
  };

  const addSigner = () => {
    if (signers.length >= 20) return;
    setSigners((prev) => [...prev, { name: '', email: '' }]);
  };

  const removeSigner = (index) => {
    setSigners((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!file) {
      setError('Selecione o arquivo PDF do contrato');
      return;
    }
    const emails = signers.map((s) => s.email.trim().toLowerCase());
    if (new Set(emails).size !== emails.length) {
      setError('Os e-mails dos signatários devem ser únicos');
      return;
    }

    setSubmitting(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('title', title);
      form.append('description', description);
      form.append('signers', JSON.stringify(signers));
      const data = await api('/documents', { method: 'POST', body: form, isForm: true });
      navigate(`/documents/${data.document.id}`);
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  };

  return (
    <div className="narrow-page">
      <div className="page-header">
        <div>
          <h1>Novo documento</h1>
          <p className="page-subtitle">Envie um PDF e defina quem deve assinar</p>
        </div>
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}

      <form onSubmit={handleSubmit} className="form card">
        <label className="field">
          <span>Título do contrato *</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} required minLength={3} maxLength={200} placeholder="Ex.: Contrato de prestação de serviços" />
        </label>

        <label className="field">
          <span>Descrição (opcional)</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="Contexto ou instruções para os signatários"
          />
        </label>

        <label className="field">
          <span>Arquivo PDF * (máx. 10 MB)</span>
          <input type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files[0] || null)} required />
        </label>

        <div className="signers-section">
          <div className="signers-header">
            <h2>Signatários</h2>
            <button type="button" className="btn btn-ghost btn-sm" onClick={addSigner}>+ Adicionar</button>
          </div>
          <p className="hint">Cada signatário receberá um link único e seguro por e-mail. Não é necessário ter conta para assinar.</p>
          {signers.map((signer, index) => (
            <div className="signer-row" key={index}>
              <input
                placeholder="Nome completo"
                value={signer.name}
                onChange={(e) => updateSigner(index, 'name', e.target.value)}
                required
                minLength={2}
              />
              <input
                type="email"
                placeholder="email@exemplo.com"
                value={signer.email}
                onChange={(e) => updateSigner(index, 'email', e.target.value)}
                required
              />
              {signers.length > 1 ? (
                <button type="button" className="btn btn-danger-ghost btn-sm" onClick={() => removeSigner(index)} aria-label="Remover signatário">
                  ✕
                </button>
              ) : null}
            </div>
          ))}
        </div>

        <button className="btn btn-primary btn-block" disabled={submitting}>
          {submitting ? 'Enviando...' : 'Enviar para assinatura'}
        </button>
      </form>
    </div>
  );
}

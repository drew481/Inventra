import { useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface PasswordInputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  icon?: ReactNode;
}

export function PasswordInput({ icon, className = '', ...rest }: PasswordInputProps) {
  const [visible, setVisible] = useState(false);
  return (
    <div className={`input-icon-wrap password-wrap ${className}`.trim()}>
      {icon && <span className="input-leading">{icon}</span>}
      <input {...rest} type={visible ? 'text' : 'password'} className={`input ${icon ? 'has-leading ' : ''}has-trailing`} />
      <button
        type="button"
        className="input-trailing-btn"
        onClick={() => setVisible((value) => !value)}
        aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        title={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        tabIndex={-1}
      >
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}

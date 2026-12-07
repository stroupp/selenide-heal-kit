import * as React from 'react';

export interface AcmeButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visual style. */
  variant?: 'primary' | 'secondary' | 'danger';
  loading?: boolean;
  children?: React.ReactNode;
}

export interface AcmeInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  required?: boolean;
}

export interface AcmeSelectProps {
  label: string;
  options: Array<{ value: string; text: string }>;
  value: string;
  onChange: (value: string) => void;
}

export declare function AcmeButton(props: AcmeButtonProps): JSX.Element;
export declare function AcmeInput(props: AcmeInputProps): JSX.Element;
export declare function AcmeSelect(props: AcmeSelectProps): JSX.Element;

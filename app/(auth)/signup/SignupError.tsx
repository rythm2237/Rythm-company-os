"use client";
import {useEffect,useRef} from "react";

export default function SignupError({ message }: { message: string }) {
  const ref=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{ref.current?.focus();},[message]);
  return <p id="signup-error" ref={ref} className="form-error" role="alert" tabIndex={-1}>{message}</p>;
}

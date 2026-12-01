import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, LogOut, ShieldCheck, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import { TactileButton } from './TactileButton';

interface AdminAuthModalProps {
  isOpen: boolean;
  user: User | null;
  isAdmin: boolean;
  isCheckingRole: boolean;
  onClose: () => void;
  onSignInGoogle: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const AdminAuthModal: React.FC<AdminAuthModalProps> = ({
  isOpen,
  user,
  isAdmin,
  isCheckingRole,
  onClose,
  onSignInGoogle,
  onSignOut,
}) => {
  const [isBusy, setIsBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (isOpen) {
      setErrorMsg('');
      setIsBusy(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const handleGoogleLogin = async () => {
    if (isBusy) return;
    setErrorMsg('');
    setIsBusy(true);
    try {
      await onSignInGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('popup-closed-by-user')) {
        setErrorMsg('หน้าต่างเข้าสู่ระบบ Google ถูกปิดก่อนเสร็จสิ้น');
      } else if (msg.includes('unauthorized-domain')) {
        setErrorMsg('โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Console (Authentication → Authorized domains)');
      } else {
        setErrorMsg('ไม่สามารถเข้าสู่ระบบด้วย Google ได้ กรุณาลองใหม่อีกครั้ง');
      }
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose();
          }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/65 backdrop-blur-md p-0 sm:p-4"
        >
          <motion.div
            initial={{ y: '100%', scale: 0.96, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: '100%', scale: 0.96, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            className="glass-card rounded-t-3xl sm:rounded-3xl shadow-2xl w-full sm:max-w-sm p-6 pb-safe border-t sm:border border-white/70 dark:border-slate-700 relative"
          >
            {/* Mobile Sheet Grab Handle */}
            <div className="sm:hidden w-11 h-1.5 bg-slate-300 dark:bg-slate-600 rounded-full mx-auto mb-4" />

            <TactileButton
              onClick={onClose}
              variant="ghost"
              pulseRing={false}
              className="!absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-700/60"
              aria-label="ปิดหน้าต่าง"
            >
              <X className="h-5 w-5" />
            </TactileButton>

            <div className="text-center space-y-2 mb-5">
              <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-sky-600 text-white shadow-lg shadow-indigo-600/30">
                <ShieldCheck className="h-7 w-7" />
              </div>
              <h3 className="font-heading text-xl font-bold text-slate-900 dark:text-white">
                เข้าสู่ระบบผู้ดูแล (Admin)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                เข้าสู่ระบบด้วยบัญชี Google ผู้ดูแลเพื่ออัปโหลดไฟล์ Excel / CSV ขึ้นฐานข้อมูล Firebase ให้ทุกเครื่องดูข้อมูลได้แบบเรียลไทม์
              </p>
            </div>

            {user && !isAdmin && !isCheckingRole && (
              <div className="mb-4 rounded-2xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 p-3.5 text-xs text-amber-800 dark:text-amber-200 space-y-1.5">
                <div className="font-heading font-semibold flex items-center gap-1.5">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>บัญชีนี้ไม่มีสิทธิ์ผู้ดูแล</span>
                </div>
                <p className="opacity-90 break-all">
                  กำลังเข้าสู่ระบบด้วย: <span className="font-semibold">{user.email || user.uid}</span>
                </p>
                <p className="opacity-85">
                  กรุณาเปลี่ยนเป็นบัญชี Google ผู้ดูแลหลักเพื่ออัปโหลดไฟล์
                </p>
              </div>
            )}

            {errorMsg && (
              <div className="mb-4 rounded-2xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 p-3 text-xs font-medium text-rose-700 dark:text-rose-300 text-center">
                {errorMsg}
              </div>
            )}

            <div className="space-y-2.5">
              <TactileButton
                variant="primary"
                disabled={isBusy || isCheckingRole}
                onClick={() => void handleGoogleLogin()}
                className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 text-white font-heading text-sm font-semibold shadow-lg shadow-sky-600/25 flex items-center justify-center gap-2.5 disabled:opacity-60"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                <span>
                  {isBusy || isCheckingRole
                    ? 'กำลังตรวจสอบสิทธิ์...'
                    : user
                      ? 'เปลี่ยนบัญชี Google'
                      : 'เข้าสู่ระบบด้วย Google'}
                </span>
              </TactileButton>

              {user && (
                <TactileButton
                  variant="surface"
                  onClick={() => void onSignOut()}
                  className="w-full min-h-[44px] px-4 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-heading text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <LogOut className="h-4 w-4" />
                  <span>ออกจากระบบบัญชีปัจจุบัน</span>
                </TactileButton>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

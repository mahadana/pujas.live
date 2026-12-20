import ForgotPasswordContent from "@/components/auth/ForgotPasswordContent";
import PageLayout from "@/components/PageLayout";

const ForgotPasswordPage = () => (
  <PageLayout title="Forgot Password" userButton={false}>
    <ForgotPasswordContent />
  </PageLayout>
);

export default ForgotPasswordPage;

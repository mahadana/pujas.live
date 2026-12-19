import PageLayout from "@/components/PageLayout";
import RegisterContent from "@/components/auth/RegisterContent";

const RegisterPage = () => (
  <PageLayout title="Create Account" userButton={false}>
    <RegisterContent />
  </PageLayout>
);

export default RegisterPage;

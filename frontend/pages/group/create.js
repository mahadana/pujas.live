import GroupCreateContent from "@/components/GroupCreateContent";
import PageLayout from "@/components/PageLayout";

const GroupCreatePage = () => (
  <PageLayout requireUser title="Create Group">
    {() => <GroupCreateContent />}
  </PageLayout>
);

export default GroupCreatePage;

import IconButton from "@material-ui/core/IconButton";
import CancelIcon from "@material-ui/icons/Cancel";

import { nextLinkProps } from "@/components/Link";

const CloseButtonLink = ({ className, onClick, ...props }) => {
  return (
    <IconButton
      {...nextLinkProps(props)}
      className={className}
      onClick={onClick}
    >
      <CancelIcon style={{ fontSize: "1em" }} />
    </IconButton>
  );
};

export default CloseButtonLink;
